import { ACCESS_KEY, REFRESH_KEY, castsLabel } from './fishing/config.js';
import { ApiClient, getAccessToken, getRefreshToken, tokenRequest } from './fishing/api.js';
import { fishingSpot } from './fishing/lake.js';
import { moveStrip, renderStrip } from './fishing/reel.js';
import { reelWinnerMismatch } from './fishing/contract.js';

const EXPIRES_KEY = 'mocnydrop_access_expires_at';
const LEGACY_KEY = 'mocnydrop_token';
const REFRESH_MARGIN_MS = 60 * 1000;
const HISTORY_LIMIT = 15;
const DEFAULT_ICON = 'assets/icons/anchovy.png';

function storageGet(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function storageSet(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* prywatny tryb przeglądarki */ }
}

function storageRemove(key) {
  try { window.localStorage.removeItem(key); } catch { /* prywatny tryb przeglądarki */ }
}

function getAccessExpiresAt() {
  const value = Number(storageGet(EXPIRES_KEY));
  return Number.isFinite(value) && value > 0 ? value : 0;
}
/** Migracja ze starego, jednorazowego tokenu na parę access/refresh. */
function migrateLegacyStorage() {
  storageRemove(LEGACY_KEY);
}

const SoundFx = {
  ctx: null,
  init() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
  },
  playTone(freq, type = 'sine', duration = 0.15, vol = 0.1) {
    try {
      this.init();
      if (!this.ctx || this.ctx.state === 'suspended') {
        this.ctx?.resume();
      }
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      gain.gain.setValueAtTime(vol, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch {}
  },
  coin() {
    this.playTone(987.77, 'triangle', 0.1, 0.12);
    setTimeout(() => this.playTone(1318.51, 'triangle', 0.2, 0.15), 80);
  },
  splash() {
    this.playTone(220, 'sine', 0.25, 0.1);
    setTimeout(() => this.playTone(330, 'sine', 0.2, 0.08), 100);
  },
  fanfare() {
    [523.25, 659.25, 783.99, 1046.50].forEach((freq, idx) => {
      setTimeout(() => this.playTone(freq, 'triangle', 0.28, 0.18), idx * 110);
    });
  },
  loss() {
    this.playTone(260, 'sawtooth', 0.2, 0.08);
    setTimeout(() => this.playTone(190, 'sawtooth', 0.35, 0.1), 160);
  }
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const text = document.createElement('span');
  text.textContent = message;
  const close = document.createElement('button');
  close.className = 'toast-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Zamknij powiadomienie');
  close.innerHTML = '&times;';
  close.addEventListener('click', () => toast.remove());
  toast.append(text, close);

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4200);
}

function formatMoney(amount) {
  return Number(amount ?? 0).toFixed(2).replace('.', ',');
}

function formatChance(value) {
  const n = Number(value ?? 0);
  return n.toLocaleString('pl-PL', { maximumFractionDigits: 4 }) + '%';
}

function formatCountdown(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (v) => String(v).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function esc(str) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(str ?? '').replace(/[&<>"']/g, (c) => map[c]);
}

function iconOf(item) {
  return esc(item.ikona || DEFAULT_ICON);
}

function poolIcons(items, detail = item => formatChance(item.szansa_procent)) {
  return (items || []).map(item => {
    const tip = `${item.nazwa} · ${detail(item)}`;
    return `
      <span class="pool-icon" tabindex="0" style="--rarity:${esc(item.kolor)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">
        <img src="${iconOf(item)}" alt="">
      </span>
    `;
  }).join('');
}

class MocnyDropApp {
  constructor() {
    this.api = new ApiClient(this);
    this.user = null;
    this.saldo = 0;
    this.currentMode = 'fish';
    this.activeRods = [];
    this.catalog = [];
    this.activeCases = [];
    this.inventory = [];
    this.profileSummary = {};
    this.selectedInventoryIds = new Set();
    this.inventoryBusy = false;
    this.historySummary = null;
    this.isCasting = false;
    this.selectedRodId = null;

    this.freeCaseReadyAt = null;
    this.freeCaseTimer = null;
    this.refreshPromise = null;
    this.authBusy = false;
    this.winFrame = null;
  }

  async init() {
    // Migracja: stary token z poprzedniej wersji UI nie jest już używany.
    migrateLegacyStorage();

    this.bindCatalog();
    this.bindPoolTooltip();
    this.bindNavigation();
    this.bindAuthModals();
    this.bindSceneControls();
    this.bindFreeCase();
    this.bindProfile();

    await Promise.allSettled([
      this.loadRods(),
      this.loadCases(),
      this.loadCatalog(),
    ]);

    const params = this.readUrlParams();

    if (params.code) {
      this.clearUrlParams();
      await this.completeOAuthRedirect(params.code);
    } else if (params.loginError) {
      this.clearUrlParams();
      const message = this.loginErrorMessage(params.loginError);
      showToast(message, 'error');
      this.setAuthError(message);
      this.switchAuthTab('login');
      this.openModal('auth-modal');
    } else if (getAccessToken() || getRefreshToken()) {
      await this.loadMe();
    }

    this.renderSessionState();
  }

  bindCatalog() {
    const source = document.getElementById('pool-source');
    const rarity = document.getElementById('pool-rarity');
    for (const select of [source, rarity]) select.addEventListener('change', () => this.renderPool());
    document.getElementById('rail-link').addEventListener('click', () => this.switchMode('history'));
  }

  async loadCatalog() {
    try {
      const data = await this.api.fetch('katalog.php', { auth: false });
      this.catalog = data.przedmioty;
      const rarity = document.getElementById('pool-rarity');
      for (const item of data.rzadkosci) rarity.add(new Option(item.nazwa, item.kod));
      this.renderPool();
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  renderRail(items = []) {
    const track = document.getElementById('drop-track');
    track.parentElement.hidden = items.length === 0;
    track.innerHTML = poolIcons(items, item => formatMoney(item.wygrana_wartosc) + ' mon.');
    track.scrollLeft = 0;
  }

  renderPool() {
    const all = document.getElementById('pool-source').value === 'all';
    document.getElementById('pool-title').textContent = all ? 'Katalog przedmiotów' : 'Możliwe dropy';
    const rarity = document.getElementById('pool-rarity').value;
    const rod = this.activeRods.find(r => r.id === this.selectedRodId);
    const pool = all ? this.catalog : rod?.przedmioty || [];
    const items = pool.filter(item => !rarity || item.rzadkosc_kod === rarity);
    document.getElementById('pool-grid').innerHTML = items.map(item => `
      <div class="drop-item" style="--rarity:${esc(item.kolor)}">
        <div class="drop-details">
          <span>${esc(item.rzadkosc)}</span>
          ${all ? '' : `<b>${formatChance(item.szansa_procent)}</b>`}
        </div>
        <img src="${iconOf(item)}" alt="">
        <strong>${esc(item.nazwa)}</strong>
        <span class="drop-price">${formatMoney(item.wartosc)} mon.</span>
      </div>`).join('') || '<p class="hint">Brak przedmiotów w tej kategorii.</p>';
  }

  bindPoolTooltip() {
    const tip = document.createElement('div');
    tip.className = 'pool-tip';
    tip.hidden = true;
    document.body.appendChild(tip);

    const show = (icon) => {
      tip.textContent = icon.dataset.tip;
      tip.style.setProperty('--rarity', icon.style.getPropertyValue('--rarity'));
      tip.hidden = false;
      const r = icon.getBoundingClientRect();
      const w = tip.offsetWidth;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
      const top = r.top - tip.offsetHeight - 8;
      tip.style.left = `${left}px`;
      tip.style.top = `${top < 8 ? r.bottom + 8 : top}px`;
    };
    const hide = () => { tip.hidden = true; };

    document.addEventListener('mouseover', (e) => {
      const icon = e.target.closest?.('.pool-icon');
      if (icon) show(icon); else hide();
    });
    document.addEventListener('focusin', (e) => {
      const icon = e.target.closest?.('.pool-icon');
      if (icon) show(icon); else hide();
    });
    document.addEventListener('scroll', hide, { passive: true });
  }

  /* ------------------------------------------------------------------ */
  /* OAuth 2.0 front: kod autoryzacyjny -> access + refresh token        */
  /* ------------------------------------------------------------------ */

  readUrlParams() {
    const params = new URLSearchParams(window.location.search);
    return { code: params.get('code'), loginError: params.get('login_error') };
  }

  clearUrlParams() {
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    url.searchParams.delete('login_error');
    if (!url.searchParams.toString()) url.search = '';
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  }

  loginErrorMessage(raw) {
    const known = {
      invalid_credentials: 'Nieprawidłowy login lub hasło.',
      login_rate_limited: 'Zbyt wiele nieudanych prób logowania. Spróbuj ponownie później.',
      account_blocked: 'Konto jest zablokowane.',
      unauthorized: 'Nieprawidłowy login lub hasło.',
      access_denied: 'Autoryzacja została odrzucona.',
      invalid_grant: 'Kod autoryzacyjny jest nieprawidłowy lub wygasł.',
      invalid_request: 'Nieprawidłowe żądanie autoryzacji.',
      server_error: 'Błąd serwera — spróbuj ponownie.',
    };
    const key = String(raw ?? '').trim();
    if (!key) return 'Logowanie nie udało się.';
    return known[key] || `Logowanie nie udało się (${key}).`;
  }

  /** Krok 1: login + hasło -> jednorazowy kod autoryzacyjny z login.php. */
  async beginOAuth(login, password) {
    const data = await this.api.fetch('login.php', {
      method: 'POST',
      body: { login, password },
      auth: false,
    });

    if (!data.code) {
      const err = new Error('Serwer nie zwrócił kodu autoryzacyjnego.');
      err.kod = 'invalid_grant';
      throw err;
    }

    return this.exchangeCode(data.code);
  }

  /** Krok 2: kod autoryzacyjny -> access token + refresh token. */
  async exchangeCode(code) {
    const data = await tokenRequest({ grant_type: 'authorization_code', code });

    if (!data.access_token) {
      const err = new Error('Serwer nie zwrócił tokenu dostępu.');
      err.kod = 'invalid_grant';
      throw err;
    }

    this.storeTokens(data);

    if (data.user) {
      this.user = data.user;
      this.selectedRodId = null;
      this.saldo = data.user.saldo ?? 0;
    }

    this.renderSessionState();
    return data;
  }

  /**
   * Wymienia refresh token na nowy access token.
   * Zwraca: 'ok' | 'expired' (serwer odrzucił refresh) | 'offline' (sieć).
   * Wywołania równoległe współdzielą jedno żądanie.
   */
  async refreshAccessToken() {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return 'expired';
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const data = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
        this.storeTokens(data);
        if (data.user) {
          this.user = data.user;
          this.saldo = data.user.saldo ?? this.saldo;
        }
        this.renderSessionState();
        return 'ok';
      } catch (err) {
        if (err.kod === 'network_error' || err.kod === 'bad_response') return 'offline';
        return 'expired';
      }
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  /** Proaktywne odświeżenie, gdy access token wkrótce wygaśnie. */
  async ensureFreshToken() {
    if (!getAccessToken() && !getRefreshToken()) return false;

    const expiresAt = getAccessExpiresAt();
    if (getAccessToken() && (!expiresAt || expiresAt - Date.now() > REFRESH_MARGIN_MS)) {
      return true;
    }

    // Brak refresh tokenu, a access token jest — niech decyzję podejmie API.
    if (getAccessToken() && !getRefreshToken()) return true;

    const result = await this.refreshAccessToken();
    if (result === 'ok') return true;
    if (result === 'expired') this.handleSessionExpired();
    return false;
  }

  storeTokens(data) {
    storageSet(ACCESS_KEY, data.access_token);
    if (data.refresh_token) storageSet(REFRESH_KEY, data.refresh_token);
    const seconds = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
    storageSet(EXPIRES_KEY, String(Date.now() + seconds * 1000));
  }

  clearTokens() {
    storageRemove(ACCESS_KEY);
    storageRemove(REFRESH_KEY);
    storageRemove(EXPIRES_KEY);
  }

  clearSessionState() {
    this.clearTokens();
    this.user = null;
    this.saldo = 0;
    this.inventory = [];
    this.profileSummary = {};
    this.selectedInventoryIds.clear();
    this.historySummary = null;
    this.freeCaseReadyAt = null;
    clearInterval(this.freeCaseTimer);
    this.freeCaseTimer = null;

    this.renderSessionState();
    this.renderRods();
    this.renderHistoryTable([]);
    this.closeModal('profile-modal');
  }

  /** Sesja wygasła na dobre (refresh odrzucony) — czyścimy stan i UI. */
  handleSessionExpired() {
    if (!this.user && !getAccessToken() && !getRefreshToken()) return;

    this.clearSessionState();
    showToast('Sesja wygasła — zaloguj się ponownie.', 'error');
  }

  /** Logowanie po powrocie z przekierowania OAuth: /?code=... */
  async completeOAuthRedirect(code) {
    try {
      await this.exchangeCode(code);
      await this.loadMe();
      showToast(`Witaj, ${this.user?.login || 'graczu'}!`, 'success');
      SoundFx.coin();
    } catch (err) {
      const message = this.loginErrorMessage(err.kod || err.message);
      this.setAuthError(message);
      showToast(message, 'error');
      this.switchAuthTab('login');
      this.openModal('auth-modal');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Sesja                                                               */
  /* ------------------------------------------------------------------ */

  async loadMe() {
    try {
      const data = await this.api.fetch('me.php');
      this.user = data.user;
      this.selectedRodId = null;
      this.saldo = data.saldo ?? data.user?.saldo ?? 0;
      this.renderSessionState();
      await Promise.allSettled([
        this.loadInventory(),
        this.loadHistory(),
        this.loadFreeCase(),
      ]);
    } catch (err) {
      if (err.status === 401) return; // auto-refresh / handleSessionExpired już zadziałały
      showToast(err.message, 'error');
    }
  }

  renderSessionState() {
    const isLogged = Boolean(this.user);
    const authBox = document.getElementById('nav-auth-box');
    const guestBox = document.getElementById('nav-guest-box');
    guestBox.hidden = isLogged;
    authBox.hidden = !isLogged;

    if (isLogged) {
      const saldoEl = document.getElementById('nav-saldo-val');
      const loginEl = document.getElementById('nav-user-login');
      const avatar = document.getElementById('nav-avatar');
      if (saldoEl) saldoEl.textContent = formatMoney(this.saldo);
      if (loginEl) loginEl.textContent = this.user.login;
      avatar.textContent = this.user.login.slice(0, 1).toUpperCase();
    } else {
      this.historySummary = null;
      this.renderRail();
      this.renderFreeCase();
      this.renderHistoryDashboard(null);
    }

    this.adminPanel?.setSession(this.user);
  }

  async login(login, password) {
    this.setAuthBusy(true);
    this.clearAuthError();
    try {
      await this.beginOAuth(login, password);
      await this.loadMe();
      this.closeModal('auth-modal');
      this.resetAuthForms();
      showToast(`Witaj, ${this.user?.login || login}!`, 'success');
      SoundFx.coin();
    } catch (err) {
      const message = err.message || this.loginErrorMessage(err.kod || '');
      this.setAuthError(message);
      showToast(message, 'error');
      SoundFx.loss();
    } finally {
      this.setAuthBusy(false);
    }
  }

  async register(login, email, password) {
    try {
      const data = await this.api.fetch('register.php', {
        method: 'POST',
        body: { login, email, password },
        auth: false,
      });
      showToast(data.message || 'Konto utworzone.', 'success');
      SoundFx.fanfare();
      await this.login(login, password);
    } catch (err) {
      this.setAuthError(err.message);
      showToast(err.message, 'error');
    }
  }

  async registerDemo() {
    const suffix = Math.random().toString(36).slice(2, 8);
    const demoLogin = `gracz_${suffix}`;
    this.setAuthBusy(true);
    try {
      await this.register(demoLogin, `${demoLogin}@mocnydrop.local`, 'demo12345');
    } finally {
      this.setAuthBusy(false);
    }
  }

  async logout(userInitiated = true) {
    // Wywołanie musi polecieć także z samym refresh tokenem — inaczej serwer
    // nie unieważni sesji (ApiClient odświeży access token przed retry).
    if ((getAccessToken() || getRefreshToken()) && userInitiated) {
      try { await this.api.fetch('logout.php', { method: 'POST' }); } catch { /* i tak czyścimy lokalnie */ }
    }

    this.clearSessionState();

    if (userInitiated) {
      showToast('Wylogowano.', 'info');
    }
  }

  requireLogin(message) {
    if (this.user) return true;
    showToast(message, 'info');
    this.switchAuthTab('login');
    this.openModal('auth-modal');
    return false;
  }

  setSaldo(value) {
    this.saldo = Number(value ?? 0);
    this.renderSessionState();
  }

  notify(message, type = 'info') {
    showToast(message, type);
  }

  async refreshPlayerData() {
    await Promise.allSettled([
      this.loadInventory(),
      this.loadHistory(),
    ]);
  }

  /* ------------------------------------------------------------------ */
  /* Profil gracza (dane konta + posiadane przedmioty)                   */
  /* ------------------------------------------------------------------ */

  bindProfile() {
    document.getElementById('btn-profile')?.addEventListener('click', () => this.openProfile());
    document.getElementById('btn-profile-logout')?.addEventListener('click', () => this.logout(true));
  }

  async openProfile(entryId = null) {
    if (!this.requireLogin('Zaloguj się, aby zobaczyć profil.')) return;
    this.selectedInventoryIds.clear();
    if (entryId) this.selectedInventoryIds.add(Number(entryId));
    const content = document.getElementById('profile-content');
    if (content) content.innerHTML = '<p class="hint">Wczytywanie profilu…</p>';
    this.openModal('profile-modal');
    document.querySelector('#profile-modal .modal-close-btn')?.focus({ preventScroll: true });
    await this.renderProfile();
    if (entryId) {
      const checked = content?.querySelector('.inv-select-cb:checked');
      checked?.scrollIntoView({ block: 'nearest' });
      checked?.focus({ preventScroll: true });
    }
  }

  async renderProfile() {
    const content = document.getElementById('profile-content');
    if (!content) return;

    try {
      const [me, inventory] = await Promise.all([
        this.api.fetch('me.php'),
        this.api.fetch('inventory.php'),
      ]);

      if (me.user) {
        this.user = me.user;
        this.saldo = me.saldo ?? me.user.saldo ?? this.saldo;
        this.renderSessionState();
      }

      this.inventory = inventory.ekwipunek || [];
      this.profileSummary = inventory.podsumowanie || me.ekwipunek || {};
      const validIds = new Set(this.inventory.map(item => Number(item.ekwipunek_id)));
      this.selectedInventoryIds = new Set(
        [...this.selectedInventoryIds].filter(id => validIds.has(id))
      );

      content.innerHTML = this.profileTemplate(this.user, this.profileSummary, this.inventory);
      this.bindInventorySelection();
      this.renderRods();
    } catch (err) {
      content.innerHTML = `<p class="hint error-text">${esc(err.message)}</p>`;
    }
  }

  profileTemplate(user, summary, items) {
    if (!user) {
      return '<p class="hint">Nie jesteś zalogowany.</p>';
    }

    const role = String(user.rola || 'user').toLowerCase();
    const itemCount = Number(summary?.liczba_przedmiotow ?? items.length);
    const totalValue = formatMoney(summary?.laczna_wartosc ?? 0);
    const rows = [
      ['Login', esc(user.login)],
      ['E-mail', user.email ? esc(user.email) : '—'],
      ['Rola', `<span class="user-role-pill ${role === 'admin' ? 'admin' : ''}">${esc(role)}</span>`],
      ['Saldo', `<strong class="profile-saldo">${formatMoney(this.saldo)} mon.</strong>`],
      [
        'Ekwipunek',
        `<span class="profile-inv-summary"><b>${itemCount}</b> szt. · <b>${totalValue} mon.</b></span>`,
      ],
    ];

    const cards = items.length
      ? items.map(item => {
          const entryId = Number(item.ekwipunek_id);
          const isChecked = this.selectedInventoryIds.has(entryId);
          return `
            <label class="fish-item-card" style="--rarity:${esc(item.kolor)}">
              <input
                type="checkbox"
                class="inv-select-cb"
                value="${entryId}"
                ${isChecked ? 'checked' : ''}
                aria-label="Zaznacz ${esc(item.nazwa)}"
              >
              <span class="inv-check-box" aria-hidden="true"></span>
              <div class="fish-icon-wrap">
                <img src="${iconOf(item)}" alt="">
              </div>
              <div class="fish-name">${esc(item.nazwa)}</div>
              <span class="fish-rarity-pill">${esc(item.rzadkosc)}</span>
              ${item.zarzuty_pozostale !== null && item.zarzuty_pozostale !== undefined
                ? `<div class="fish-casts">${castsLabel(item.zarzuty_pozostale)}</div>` : ''}
              <div class="fish-val">${formatMoney(item.wartosc)} mon.</div>
            </label>
          `;
        }).join('')
      : '<p class="hint profile-empty">Ekwipunek jest pusty — zarzuć wędkę albo otwórz skrzynkę.</p>';

    const toolbarActions = items.length
      ? `
        <div class="inv-toolbar-actions">
          <button type="button" id="btn-inv-toggle-all" class="btn btn-ghost btn-sm">Zaznacz wszystko</button>
          <button type="button" id="btn-inv-sell-selected" class="btn btn-gold btn-sm" disabled>Sprzedaj zaznaczone</button>
        </div>
      `
      : '';

    return `
      <dl class="profile-account">
        ${rows.map(([label, value]) => `
          <div class="profile-row">
            <dt>${label}</dt>
            <dd>${value}</dd>
          </div>
        `).join('')}
      </dl>
      <div class="inv-toolbar">
        <div class="inv-toolbar-title">
          <h4 class="profile-heading">Posiadane przedmioty</h4>
          <span id="inv-selection-meta" class="hint">${itemCount} szt. · ${totalValue} mon.</span>
        </div>
        ${toolbarActions}
      </div>
      <div class="inv-grid">${cards}</div>
    `;
  }

  bindInventorySelection() {
    const content = document.getElementById('profile-content');
    if (!content) return;

    content.querySelectorAll('.inv-select-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const id = Number(cb.value);
        if (cb.checked) this.selectedInventoryIds.add(id);
        else this.selectedInventoryIds.delete(id);
        this.syncInventoryToolbar();
      });
    });

    document.getElementById('btn-inv-toggle-all')?.addEventListener('click', () => {
      const allIds = this.inventory.map(item => Number(item.ekwipunek_id));
      const allSelected = allIds.length > 0 && allIds.every(id => this.selectedInventoryIds.has(id));
      if (allSelected) {
        this.selectedInventoryIds.clear();
      } else {
        allIds.forEach(id => this.selectedInventoryIds.add(id));
      }
      content.querySelectorAll('.inv-select-cb').forEach(cb => {
        cb.checked = this.selectedInventoryIds.has(Number(cb.value));
      });
      this.syncInventoryToolbar();
    });

    document.getElementById('btn-inv-sell-selected')?.addEventListener('click', () => {
      void this.sellSelectedInventory();
    });

    this.syncInventoryToolbar();
  }

  syncInventoryToolbar() {
    const count = this.selectedInventoryIds.size;
    const total = this.inventory.length;
    const toggleBtn = document.getElementById('btn-inv-toggle-all');
    const sellBtn = document.getElementById('btn-inv-sell-selected');
    const metaEl = document.getElementById('inv-selection-meta');
    const selectedVal = count > 0
      ? this.inventory
        .filter(item => this.selectedInventoryIds.has(Number(item.ekwipunek_id)))
        .reduce((sum, item) => sum + Number(item.wartosc || 0), 0)
      : 0;

    if (toggleBtn) {
      toggleBtn.textContent = total > 0 && count === total ? 'Odznacz wszystko' : 'Zaznacz wszystko';
      toggleBtn.disabled = this.inventoryBusy || total === 0;
    }

    if (sellBtn) {
      sellBtn.disabled = this.inventoryBusy || count === 0;
      sellBtn.textContent = count > 0
        ? `Sprzedaj zaznaczone (${count}) · +${formatMoney(selectedVal)} mon.`
        : 'Sprzedaj zaznaczone';
    }

    if (metaEl) {
      if (count > 0) {
        metaEl.textContent = `Zaznaczono: ${count} z ${total} · do odbioru ${formatMoney(selectedVal)} mon.`;
      } else {
        const totalValue = formatMoney(this.profileSummary?.laczna_wartosc ?? 0);
        metaEl.textContent = `${Number(this.profileSummary?.liczba_przedmiotow ?? total)} szt. · ${totalValue} mon.`;
      }
    }
  }

  async sellSelectedInventory() {
    if (this.inventoryBusy || this.selectedInventoryIds.size === 0) return;

    const ids = [...this.selectedInventoryIds];
    const selectedItems = this.inventory.filter(item => this.selectedInventoryIds.has(Number(item.ekwipunek_id)));
    const selectedVal = selectedItems.reduce((sum, item) => sum + Number(item.wartosc || 0), 0);
    const hasActiveRod = selectedItems.some(item => Number(item.zarzuty_pozostale || 0) > 0);
    const rodNote = hasActiveRod ? ' Uwaga: wśród zaznaczonych są wędki z pozostałymi zarzutami.' : '';

    if (!window.confirm(`Sprzedać ${ids.length} zaznaczonych przedmiotów za ${formatMoney(selectedVal)} monet?${rodNote}`)) {
      return;
    }

    this.inventoryBusy = true;
    this.syncInventoryToolbar();

    const BATCH_LIMIT = 200;
    let soldCount = 0;
    let earnedCoins = 0;
    let lastData = null;

    try {
      for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
        const batch = ids.slice(i, i + BATCH_LIMIT);
        const data = await this.api.fetch('inventory.php', {
          method: 'POST',
          body: { akcja: 'sprzedaj', ekwipunek_ids: batch },
        });
        lastData = data;
        soldCount += Number(data.liczba_sprzedanych || 0);
        earnedCoins += Number(data.otrzymane_monety || 0);
        this.setSaldo(data.nowe_saldo);
        this.inventory = data.ekwipunek || [];
        this.profileSummary = data.podsumowanie || {};
        batch.forEach(id => this.selectedInventoryIds.delete(id));
      }

      SoundFx.coin();
      this.selectedInventoryIds.clear();
      const msg = ids.length <= BATCH_LIMIT && lastData?.message
        ? lastData.message
        : `Sprzedano ${soldCount} szt. za ${formatMoney(earnedCoins)} monet.`;
      showToast(msg, 'gold');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (lastData) {
        const content = document.getElementById('profile-content');
        if (content) {
          content.innerHTML = this.profileTemplate(this.user, this.profileSummary, this.inventory);
          this.bindInventorySelection();
        }
        this.renderRods();
      }
      this.inventoryBusy = false;
      this.syncInventoryToolbar();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Nawigacja                                                           */
  /* ------------------------------------------------------------------ */

  bindNavigation() {
    document.querySelectorAll('[data-target-mode]').forEach(btn => {
      btn.addEventListener('click', () => this.switchMode(btn.dataset.targetMode));
    });

    document.getElementById('btn-nav-logout')?.addEventListener('click', () => this.logout(true));
  }

  switchMode(modeId) {
    const isAdmin = String(this.user?.rola || '').toLowerCase() === 'admin';
    if (modeId === 'admin' && !isAdmin) modeId = 'fish';

    this.currentMode = modeId;

    document.querySelectorAll('[data-target-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.targetMode === modeId);
    });

    document.querySelectorAll('.mode-arena-section').forEach(sec => {
      sec.style.display = sec.id === `arena-${modeId}` ? 'block' : 'none';
    });

    this.adminPanel?.setMode(modeId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ------------------------------------------------------------------ */
  /* Łowisko                                                             */
  /* ------------------------------------------------------------------ */

  async loadRods() {
    const container = document.getElementById('rods-container');
    try {
      const data = await this.api.fetch('wedki.php', { auth: false });
      this.activeRods = data.wedki || [];
      this.renderRods();
      if (this.activeCases.length) this.renderCases();
    } catch (err) {
      if (container) container.innerHTML = `<p class="hint error-text">${esc(err.message)}</p>`;
    }
  }

  rodCasts(rodId) {
    return this.inventory
      .filter(item => Number(item.wedka_id) === Number(rodId))
      .reduce((sum, item) => sum + Number(item.zarzuty_pozostale || 0), 0);
  }

  rodForItem(przedmiotId) {
    return this.activeRods.find(r => Number(r.przedmiot_id) === Number(przedmiotId)) || null;
  }

  renderRods() {
    const container = document.getElementById('rods-container');
    if (!container) return;

    if (!this.activeRods.length) {
      container.innerHTML = '<p class="hint">Brak dostępnych wędek.</p>';
      return;
    }

    const selected = this.activeRods.find(r => r.id === this.selectedRodId)
      || this.activeRods.find(r => this.rodCasts(r.id) > 0)
      || this.activeRods.find(r => fishingSpot(r.ikona).key === 'splawikowa')
      || this.activeRods[0];

    container.innerHTML = this.activeRods.map(rod => {
      const casts = this.rodCasts(rod.id);
      const spot = fishingSpot(rod.ikona);
      return `
        <button type="button" class="rod-card" data-rod-id="${rod.id}"
                aria-pressed="${rod.id === selected.id}" style="--rod-color:${spot.accent}"
                title="${esc(rod.opis)}" ${this.isCasting ? 'disabled' : ''}>
          <img class="rod-icon" src="${iconOf(rod)}" alt="">
          <strong>${esc(rod.nazwa)}</strong>
          ${casts ? `<small>${castsLabel(casts)}</small>` : ''}
        </button>`;
    }).join('');
    container.querySelectorAll('.rod-card').forEach(button => {
      button.addEventListener('click', () => {
        if (this.isCasting) return;
        const rod = this.activeRods.find(r => r.id === Number(button.dataset.rodId));
        document.getElementById('pool-source').value = 'rod';
        document.getElementById('pool-rarity').value = '';
        this.selectRodInScene(rod);
        const scene = document.getElementById('main-fishing-scene');
        if (scene.getBoundingClientRect().top < 0) scene.scrollIntoView({ block: 'center' });
      });
    });
    if (!this.isCasting) this.selectRodInScene(selected);
  }

  selectRodInScene(rod) {
    this.selectedRodId = rod.id;
    for (const card of document.querySelectorAll('.rod-card')) {
      card.setAttribute('aria-pressed', Number(card.dataset.rodId) === rod.id);
    }
    const picker = document.getElementById('rods-container');
    const active = picker.querySelector('[aria-pressed="true"]');
    if (active && picker.scrollWidth > picker.clientWidth) {
      picker.scrollLeft = active.offsetLeft - (picker.clientWidth - active.offsetWidth) / 2;
    }
    const scene = document.getElementById('main-fishing-scene');
    const casts = this.rodCasts(rod.id);
    const label = !this.user ? 'Zaloguj się, aby łowić' : casts ? 'Zarzuć wędkę' : 'Zdobądź w skrzynkach';
    scene.setAttribute('label', label);
    scene.select(rod.id, { nazwa: rod.nazwa, ikona: rod.ikona, zarzuty: casts });
    this.renderPool();
  }

  async castFishingRod(rodId) {
    if (this.isCasting) return;
    if (!this.requireLogin('Zaloguj się, aby łowić.')) return;

    if (this.rodCasts(rodId) <= 0) {
      this.switchMode('cases');
      return;
    }

    if (!(await this.ensureFreshToken())) return;

    await customElements.whenDefined('fishing-scene');
    const scene = document.getElementById('main-fishing-scene');
    if (!scene || scene.busy || this.isCasting) return;

    this.isCasting = true;
    document.querySelectorAll('.rod-card').forEach(b => { b.disabled = true; });
    scene.scrollIntoView({ behavior: scene.reduced ? 'instant' : 'smooth', block: 'center' });

    try {
      await scene.cast(rodId);
    } catch {
      // Komunikat błędu i przycisk zamknięcia wyświetla scena.
    } finally {
      this.isCasting = false;
      this.renderRods();
    }
  }

  bindSceneControls() {
    customElements.whenDefined('fishing-scene').then(() => {
      const scene = document.getElementById('main-fishing-scene');
      if (!scene) return;

      scene.addEventListener('splash', () => SoundFx.splash());
      scene.addEventListener('reeltick', () => SoundFx.playTone(680, 'triangle', 0.045, 0.035));
      scene.addEventListener('inventoryrequest', event => this.openProfile(event.detail));
      scene.addEventListener('catch', (event) => {
        this.setSaldo(event.detail.payload.saldo_po);
        SoundFx.fanfare();
        this.refreshPlayerData();
      });

      scene.addEventListener('castrequest', (event) => {
        event.preventDefault();
        if (event.detail.rodId !== null) {
          this.castFishingRod(event.detail.rodId);
        } else if (this.requireLogin('Zaloguj się, aby łowić.')) {
          showToast('Nie masz żadnej wędki — zdobądź ją w skrzynkach.', 'error');
        }
      });

      scene.addEventListener('error', async (event) => {
        const { kod, status } = event.detail || {};
        if (status !== 401 && kod !== 'unauthorized') return;

        const result = await this.refreshAccessToken();
        if (result === 'ok') {
          showToast('Sesja odświeżona — możesz zarzucić ponownie.', 'info');
        } else if (result === 'expired') {
          this.handleSessionExpired();
        } else {
          showToast('Brak połączenia z serwerem — spróbuj ponownie.', 'error');
        }
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Skrzynki                                                            */
  /* ------------------------------------------------------------------ */

  async loadCases() {
    const container = document.getElementById('cases-container');
    try {
      const data = await this.api.fetch('skrzynki.php', { auth: false });
      this.activeCases = data.skrzynki || [];
      this.renderCases();
    } catch (err) {
      if (container) container.innerHTML = `<p class="hint error-text">${esc(err.message)}</p>`;
    }
  }

  renderCases() {
    const container = document.getElementById('cases-container');
    if (!container) return;

    if (!this.activeCases.length) {
      container.innerHTML = '<p class="hint">Brak dostępnych skrzynek.</p>';
      return;
    }

    const withCasts = (items) => (items || []).map(item => {
      const rod = this.rodForItem(item.przedmiot_id);
      return rod
        ? { ...item, nazwa: `${item.nazwa} · ${castsLabel(rod.limit_zarzutow)}`, ikona: item.ikona || rod.ikona }
        : item;
    });

    const artwork = ['water', 'reef', 'void'];
    container.innerHTML = this.activeCases.map((caseItem, i) => `
      <div class="case-card">
        <div>
          ${caseItem.ikona ? `<img class="case-art" alt="" src="${iconOf(caseItem)}">`
            : `<svg class="case-art" viewBox="0 0 240 160" aria-hidden="true">
              <use href="assets/icons/cases.svg#${artwork[i] || 'daily'}"/></svg>`}
          <h4>${esc(caseItem.nazwa)}</h4>
          <div class="case-cost">${formatMoney(caseItem.cena)} mon.</div>
          <p class="rod-desc">${esc(caseItem.opis || '')}</p>
          <div class="rod-pool">${poolIcons(withCasts(caseItem.przedmioty))}</div>
        </div>
        <div>
          <label class="case-options-row">
            <input type="checkbox" id="case-sell-check-${caseItem.id}">
            <span>Sprzedaj od razu</span>
          </label>
          <button class="btn btn-primary btn-open-case" data-case-id="${caseItem.id}">Otwórz</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('.btn-open-case').forEach(btn => {
      btn.addEventListener('click', () => {
        const caseId = Number(btn.dataset.caseId);
        const autoSell = document.getElementById(`case-sell-check-${caseId}`)?.checked || false;
        this.openCase(caseId, autoSell, btn);
      });
    });
  }

  async openCase(caseId, autoSell, button) {
    if (!this.requireLogin('Zaloguj się, aby otwierać skrzynki.')) return;

    const c = this.activeCases.find(item => Number(item.id) === Number(caseId));
    if (c && this.saldo < Number(c.cena)) {
      showToast('Za mało monet na tę skrzynkę.', 'error');
      SoundFx.loss();
      return;
    }

    button.disabled = true;
    try {
      SoundFx.splash();
      const data = await this.api.fetch('open_case.php', {
        method: 'POST',
        body: { skrzynka_id: caseId, sprzedaj_natychmiast: autoSell },
      });

      this.setSaldo(data.saldo_po);
      SoundFx.fanfare();
      this.showWinModal(data);
      await this.refreshPlayerData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Darmowa skrzynka (raz na 24 h)                                      */
  /* ------------------------------------------------------------------ */

  bindFreeCase() {
    document.getElementById('btn-free-case')?.addEventListener('click', () => this.claimFreeCase());
  }

  async loadFreeCase() {
    if (!this.user) return;
    try {
      const data = await this.api.fetch('free_case.php');
      this.freeCaseReadyAt = Date.now() + Number(data.za_sekund || 0) * 1000;
    } catch {
      this.freeCaseReadyAt = null;
    }
    this.renderFreeCase();
  }

  renderFreeCase() {
    const btn = document.getElementById('btn-free-case');
    const desc = document.getElementById('free-case-desc');
    if (!btn || !desc) return;

    clearInterval(this.freeCaseTimer);
    this.freeCaseTimer = null;

    if (!this.user) {
      btn.disabled = false;
      btn.textContent = 'Odbierz';
      desc.textContent = 'Raz na 24 godziny. Zaloguj się, aby odebrać.';
      return;
    }

    const tick = () => {
      const left = this.freeCaseReadyAt === null ? 0 : (this.freeCaseReadyAt - Date.now()) / 1000;
      if (left <= 0) {
        btn.disabled = false;
        btn.textContent = 'Odbierz';
        desc.textContent = 'Gotowa do odebrania!';
        clearInterval(this.freeCaseTimer);
        this.freeCaseTimer = null;
      } else {
        btn.disabled = true;
        btn.textContent = formatCountdown(left);
        desc.textContent = 'Następna darmowa skrzynka za:';
      }
    };

    tick();
    if (btn.disabled) {
      this.freeCaseTimer = setInterval(tick, 1000);
    }
  }

  async claimFreeCase() {
    if (!this.requireLogin('Zaloguj się, aby odebrać darmową skrzynkę.')) return;

    const btn = document.getElementById('btn-free-case');
    if (!btn) return;
    btn.disabled = true;
    try {
      SoundFx.splash();
      const data = await this.api.fetch('free_case.php', { method: 'POST' });
      this.setSaldo(data.saldo_po);
      this.freeCaseReadyAt = Date.now() + Number(data.darmowa?.za_sekund || 86400) * 1000;
      SoundFx.fanfare();
      this.showWinModal(data);
      await this.refreshPlayerData();
    } catch (err) {
      showToast(err.message, 'error');
      await this.loadFreeCase();
      return;
    }
    this.renderFreeCase();
  }

  /* ------------------------------------------------------------------ */
  /* Ekwipunek / historia                                                */
  /* ------------------------------------------------------------------ */

  async loadInventory() {
    if (!this.user) return;
    try {
      const data = await this.api.fetch('inventory.php');
      this.inventory = data.ekwipunek || [];
      this.renderRods();
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
    }
  }

  async loadHistory() {
    if (!this.user) return;
    const user = this.user;
    try {
      const data = await this.api.fetch(`history.php?limit=${HISTORY_LIMIT}`);
      if (user !== this.user) return;
      this.renderRail((data.historia || []).filter(item => item.udane));
      this.historySummary = data.podsumowanie || null;
      this.renderHistoryDashboard(this.historySummary);
      this.renderHistoryTable(data.historia || []);
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
    }
  }

  renderHistoryDashboard(summary) {
    const container = document.getElementById('history-dashboard');
    if (!container) return;

    if (!this.user) {
      container.innerHTML = `
        <div class="history-empty-banner">
          <div>
            <strong>Twoje statystyki połowów i skrzynek</strong>
            <p class="hint">Zaloguj się lub uruchom Szybkie Demo, aby zobaczyć sumę wygranych, przegranych, średni wynik oraz rekordowy łup.</p>
          </div>
        </div>
      `;
      return;
    }

    const s = summary || {};
    const total = Number(s.liczba_losowan || 0);
    const wins = Number(s.liczba_wygranych || 0);
    const losses = Number(s.liczba_przegranych || 0);
    const winRate = Number(s.skutecznosc_procent || 0);
    const sumWon = Number(s.suma_wygranych || 0);
    const sumCost = Number(s.suma_kosztow || 0);
    const netBalance = Number(s.bilans_laczny || 0);
    const avgWon = Number(s.srednia_wygrana || 0);
    const avgBalance = Number(s.sredni_bilans || 0);
    const rtpText = sumCost > 0 ? `${(Number(s.rtp || 0) * 100).toFixed(1).replace('.', ',')}%` : '—';

    const signed = (val) => `${val >= 0 ? '+' : '−'}${formatMoney(Math.abs(val))} mon.`;
    const balanceClass = netBalance > 0 ? 'is-positive' : (netBalance < 0 ? 'is-negative' : '');
    const avgClass = avgBalance > 0 ? 'gain-positive' : (avgBalance < 0 ? 'gain-negative' : '');
    const winPct = total > 0 ? Math.min(100, Math.max(0, (wins / total) * 100)) : 0;

    const rarities = Array.isArray(s.rzadkosci) ? s.rzadkosci : [];
    const totalSuccess = rarities.reduce((acc, r) => acc + Number(r.liczba || 0), 0);
    const rarityBar = totalSuccess > 0
      ? `
        <div class="history-rarity-bar" role="img" aria-label="Proporcje rzadkości trafień">
          ${rarities.map(r => {
            const pct = (Number(r.liczba || 0) / totalSuccess) * 100;
            return `<span class="history-rarity-seg" style="width:${pct.toFixed(2)}%; background:${esc(r.kolor)}" title="${esc(r.nazwa)}: ${Number(r.liczba)}"></span>`;
          }).join('')}
        </div>
        <div class="history-rarity-legend">
          ${rarities.map(r => {
            const count = Number(r.liczba || 0);
            const pct = ((count / totalSuccess) * 100).toFixed(1).replace('.', ',');
            return `
              <span class="history-rarity-chip">
                <span class="history-rarity-dot" style="background:${esc(r.kolor)}"></span>
                <span>${esc(r.nazwa)}</span>
                <strong>${count}</strong>
                <span class="hint">(${pct}%)</span>
              </span>
            `;
          }).join('')}
        </div>
      `
      : '<p class="hint">Brak trafień do podsumowania — wykonaj pierwszy rzut lub otwórz skrzynkę.</p>';

    const best = s.najlepszy_drop;
    const bestHtml = best
      ? `
        <div class="history-best-body">
          <div class="history-best-icon" style="--rarity:${esc(best.kolor)}">
            <img src="${iconOf(best)}" alt="">
          </div>
          <div class="history-best-info">
            <div class="history-best-name" style="color:${esc(best.kolor)}">${esc(best.nazwa)}</div>
            <div class="history-best-meta">
              <span class="history-best-pill" style="--rarity:${esc(best.kolor)}">${esc(best.rzadkosc)}</span>
              <span>${esc(best.typ_nazwa)}</span>
            </div>
            <div class="history-best-footer">
              <strong class="history-best-val">${formatMoney(best.wygrana_wartosc)} mon.</strong>
              <span class="hint">${esc(best.czas)}</span>
            </div>
          </div>
        </div>
      `
      : '<p class="hint">Brak rekordowego dropu — pierwsze losowanie zapisze najlepszy wynik.</p>';

    container.innerHTML = `
      <div class="history-kpi-grid">
        <article class="history-kpi-card ${balanceClass}">
          <span class="history-kpi-label">Bilans łączny</span>
          <strong class="history-kpi-value ${netBalance > 0 ? 'gain-positive' : (netBalance < 0 ? 'gain-negative' : '')}">${signed(netBalance)}</strong>
          <span class="history-kpi-meta">Zwrot (RTP): ${rtpText}</span>
        </article>
        <article class="history-kpi-card">
          <span class="history-kpi-label">Suma wygranych</span>
          <strong class="history-kpi-value history-kpi-gold">${formatMoney(sumWon)} mon.</strong>
          <span class="history-kpi-meta">Wydano łącznie: ${formatMoney(sumCost)} mon.</span>
        </article>
        <article class="history-kpi-card">
          <span class="history-kpi-label">Wygrane / Przegrane</span>
          <strong class="history-kpi-value">
            <span class="gain-positive">${wins}</span>
            <span class="history-kpi-sep">/</span>
            <span class="gain-negative">${losses}</span>
          </strong>
          <div class="history-winloss-bar" aria-hidden="true">
            <span class="history-winloss-win" style="width:${winPct.toFixed(1)}%"></span>
          </div>
          <span class="history-kpi-meta">Skuteczność: ${winRate.toFixed(1).replace('.', ',')}% · ${total} losowań</span>
        </article>
        <article class="history-kpi-card">
          <span class="history-kpi-label">Średnia na losowanie</span>
          <strong class="history-kpi-value">${formatMoney(avgWon)} mon.</strong>
          <span class="history-kpi-meta">Śr. bilans: <span class="${avgClass}">${signed(avgBalance)}</span></span>
        </article>
      </div>
      <div class="history-insights-grid">
        <section class="history-panel-card">
          <h4 class="history-panel-title">Rozkład rzadkości</h4>
          ${rarityBar}
        </section>
        <section class="history-panel-card">
          <h4 class="history-panel-title">Rekordowy łup</h4>
          ${bestHtml}
        </section>
      </div>
    `;
  }

  renderHistoryTable(entries) {
    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;

    if (!entries.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:16px" class="hint">Brak historii.</td></tr>';
      return;
    }

    tbody.innerHTML = entries.map(row => {
      const gain = Number(row.bilans);
      return `
        <tr>
          <td>${esc(row.czas)}</td>
          <td><b>${esc(row.typ_nazwa)}</b> <span class="hint">${esc(row.zrodlo || '')}</span></td>
          <td style="color:${esc(row.kolor)}; font-weight:700">
            ${esc(row.nazwa)} ${row.udane === false ? '<span class="gain-negative">(porażka)</span>' : ''}
          </td>
          <td>${formatMoney(row.koszt)} mon.</td>
          <td class="${gain >= 0 ? 'gain-positive' : 'gain-negative'}">${gain >= 0 ? '+' : ''}${formatMoney(gain)} mon.</td>
        </tr>
      `;
    }).join('');
  }

  /* ------------------------------------------------------------------ */
  /* Modal wygranej                                                      */
  /* ------------------------------------------------------------------ */

  showWinModal(data) {
    const { przedmiot: item, sprzedaz, otwarcie } = data;
    const modal = document.getElementById('win-modal');
    const content = modal.querySelector('.win-modal-content');
    const strip = document.getElementById('case-strip');
    const sell = document.getElementById('win-inventory');
    const rod = this.rodForItem(item.przedmiot_id);
    const cost = Number(otwarcie?.cena || 0);
    cancelAnimationFrame(this.winFrame);
    this.openModal('win-modal');

    const reveal = () => {
      content.classList.remove('is-rolling');
      content.classList.add('is-revealed');
      document.getElementById('win-modal-img').src = item.ikona || DEFAULT_ICON;
      document.getElementById('win-modal-name').textContent = item.nazwa;
      const rarity = document.getElementById('win-modal-rarity');
      rarity.textContent = item.rzadkosc;
      rarity.style.color = item.kolor;
      document.getElementById('win-modal-val').textContent = formatMoney(item.wartosc) + ' mon.';
      document.getElementById('win-modal-cost').textContent = cost ? formatMoney(cost) + ' mon.' : 'za darmo';
      document.getElementById('win-modal-msg').textContent = sprzedaz ? data.message
        : rod ? castsLabel(rod.limit_zarzutow) : 'Dodano do ekwipunku';
      document.getElementById('win-keep').textContent = sprzedaz ? 'Zamknij' : 'Zachowaj';
      sell.hidden = Boolean(sprzedaz) || !item.ekwipunek_id;
      sell.onclick = () => {
        this.closeModal('win-modal');
        this.openProfile(item.ekwipunek_id);
      };
      SoundFx.coin();
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches || reelWinnerMismatch(data)) {
      reveal();
      return;
    }
    content.classList.remove('is-revealed');
    content.classList.add('is-rolling');
    renderStrip(strip, data, item);
    moveStrip(strip, 0);
    const start = performance.now();
    let lastIndex;
    const frame = now => {
      if (!modal.classList.contains('open')) return;
      const progress = Math.min(1, (now - start) / 1700);
      const index = moveStrip(strip, progress);
      if (lastIndex !== index) SoundFx.playTone(680, 'triangle', 0.045, 0.035);
      lastIndex = index;
      if (progress === 1) reveal();
      else this.winFrame = requestAnimationFrame(frame);
    };
    this.winFrame = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ */
  /* Modale i formularze auth                                            */
  /* ------------------------------------------------------------------ */

  bindAuthModals() {
    document.getElementById('btn-nav-login')?.addEventListener('click', () => {
      this.clearAuthError();
      this.switchAuthTab('login');
      this.openModal('auth-modal');
    });

    document.getElementById('btn-nav-register')?.addEventListener('click', () => {
      this.clearAuthError();
      this.switchAuthTab('register');
      this.openModal('auth-modal');
    });

    document.getElementById('btn-demo-account')?.addEventListener('click', () => this.registerDemo());
    document.getElementById('btn-modal-demo')?.addEventListener('click', () => this.registerDemo());

    document.getElementById('tab-btn-login')?.addEventListener('click', () => {
      this.clearAuthError();
      this.switchAuthTab('login');
    });
    document.getElementById('tab-btn-register')?.addEventListener('click', () => {
      this.clearAuthError();
      this.switchAuthTab('register');
    });

    document.getElementById('form-login')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const login = document.getElementById('auth-login-val')?.value.trim();
      const pass = document.getElementById('auth-pass-val')?.value;
      if (login && pass) this.login(login, pass);
    });

    document.getElementById('form-register')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const login = document.getElementById('reg-login-val')?.value.trim();
      const email = document.getElementById('reg-email-val')?.value.trim();
      const pass = document.getElementById('reg-pass-val')?.value;
      if (login && email && pass) this.register(login, email, pass);
    });

    document.querySelectorAll('#auth-modal input').forEach(input => {
      input.addEventListener('input', () => this.clearAuthError());
    });

    document.querySelectorAll('.modal-close-trigger').forEach(trigger => {
      trigger.addEventListener('click', () => {
        trigger.closest('.modal-backdrop')?.classList.remove('open');
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.modal-backdrop.open').forEach(backdrop => backdrop.classList.remove('open'));
    });
  }

  openModal(modalId) {
    document.getElementById(modalId)?.classList.add('open');
  }

  closeModal(modalId) {
    document.getElementById(modalId)?.classList.remove('open');
  }

  switchAuthTab(tab) {
    const isLogin = tab === 'login';
    document.getElementById('tab-btn-login')?.classList.toggle('active', isLogin);
    document.getElementById('tab-btn-register')?.classList.toggle('active', !isLogin);
    const loginForm = document.getElementById('form-login');
    const registerForm = document.getElementById('form-register');
    if (loginForm) loginForm.style.display = isLogin ? 'block' : 'none';
    if (registerForm) registerForm.style.display = isLogin ? 'none' : 'block';
  }

  setAuthError(message) {
    const el = document.getElementById('auth-error');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  clearAuthError() {
    const el = document.getElementById('auth-error');
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  setAuthBusy(busy) {
    this.authBusy = Boolean(busy);
    document
      .querySelectorAll('#form-login button[type="submit"], #form-register button[type="submit"], #btn-modal-demo, #btn-demo-account')
      .forEach(btn => { btn.disabled = this.authBusy; });
  }

  resetAuthForms() {
    ['auth-pass-val', 'reg-pass-val', 'reg-login-val', 'reg-email-val'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.value = '';
    });
    this.clearAuthError();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new MocnyDropApp();
  window.mocnyDropApp = app;
  app.init();
});

