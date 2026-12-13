import { BUTTON_TEXT, PHASES, STATUS_TEXT, TIMINGS, castsLabel } from './config.js';
import { ApiError, createApi } from './api.js';
import { validateFishPayload } from './contract.js';
import { moveStrip, renderStrip, safeIcon } from './reel.js';
import { drawLake, drawWeather, fishingSpot } from './lake.js';
import { drawRig } from './rig.js';

const STYLE_URL = new URL('../../css/fishing-scene.css', import.meta.url);
const TEMPLATE = `
<div class="fs-stage" data-phase="idle">
  <div class="fs-view" data-ref="view" aria-hidden="true">
    <canvas data-ref="lake"></canvas>
    <canvas data-ref="weather"></canvas>
    <canvas data-ref="rig"></canvas>
    <span class="fs-spot" data-ref="spot"></span>
    <div class="fs-reel"><div class="fs-strip" data-ref="strip"></div></div>
  </div>
  <div class="fs-controls">
    <span class="fs-cost" data-ref="cost"></span>
    <span class="fs-status" data-ref="status" role="status"></span>
    <button type="button" class="fs-btn" data-ref="castBtn">Zarzuć wędkę</button>
    <span class="fs-count" data-ref="count"></span>
  </div>
</div>
<div class="fs-reveal" data-ref="reveal" role="dialog" aria-modal="false" aria-label="Złowiona nagroda" hidden>
  <div class="fs-reveal-backdrop" data-ref="revealBackdrop"></div>
  <div class="fs-card" data-ref="card">
    <p class="fs-card-kicker" data-ref="cardKicker">Złowiono</p>
    <img class="fs-card-icon" data-ref="cardIcon" alt="">
    <h3 class="fs-card-name" data-ref="cardName"></h3>
    <p class="fs-card-rarity" data-ref="cardRarity"></p>
    <dl class="fs-card-stats">
      <div><dt>Wartość</dt><dd data-ref="cardValue"></dd></div>
      <div><dt>Pozostałe zarzuty</dt><dd data-ref="cardCasts"></dd></div>
    </dl>
    <div class="fs-card-actions">
      <button type="button" class="fs-btn" data-ref="againBtn">Zarzuć ponownie</button>
      <button type="button" class="fs-btn fs-btn--ghost" data-ref="closeBtn">Zachowaj</button>
      <button type="button" class="fs-sell" data-ref="sellBtn" hidden>Sprzedaj w ekwipunku</button>
    </div>
  </div>
  <div class="fs-error" data-ref="error" hidden></div>
</div>
`;

/** Offline pula dla trybu `demo` (atrybut `demo`; używana w testach/prezentacjach). */
export const DEMO_FISH = Object.freeze([
  { przedmiot_id: 1, nazwa: 'Zielony Glon', rzadkosc: 'Pospolita', rzadkosc_kod: 'pospolita', kolor: '#94a3b8', wartosc: 1.0, ikona: 'assets/icons/green_seaweed.png', szansa_procent: 40 },
  { przedmiot_id: 2, nazwa: 'Anchois', rzadkosc: 'Pospolita', rzadkosc_kod: 'pospolita', kolor: '#94a3b8', wartosc: 3.0, ikona: 'assets/icons/anchovy.png', szansa_procent: 30 },
  { przedmiot_id: 3, nazwa: 'Płoć', rzadkosc: 'Przeciętna', rzadkosc_kod: 'przecietna', kolor: '#22c55e', wartosc: 8.0, ikona: 'assets/icons/roach.png', szansa_procent: 14 },
  { przedmiot_id: 4, nazwa: 'Jaź', rzadkosc: 'Przeciętna', rzadkosc_kod: 'przecietna', kolor: '#22c55e', wartosc: 11.0, ikona: 'assets/icons/chub.png', szansa_procent: 10 },
  { przedmiot_id: 5, nazwa: 'Okoń', rzadkosc: 'Niezła', rzadkosc_kod: 'niezla', kolor: '#3b82f6', wartosc: 22.0, ikona: 'assets/icons/largemouth_bass.png', szansa_procent: 9 },
  { przedmiot_id: 6, nazwa: 'Pstrąg Tęczowy', rzadkosc: 'Niezła', rzadkosc_kod: 'niezla', kolor: '#3b82f6', wartosc: 34.0, ikona: 'assets/icons/rainbow_trout.png', szansa_procent: 5 },
  { przedmiot_id: 7, nazwa: 'Złoty Karp', rzadkosc: 'Mityczna', rzadkosc_kod: 'mityczna', kolor: '#a855f7', wartosc: 120.0, ikona: 'assets/icons/golden_carp.png', szansa_procent: 4 },
  { przedmiot_id: 8, nazwa: 'Jesiotr', rzadkosc: 'Niesamowita', rzadkosc_kod: 'niesamowita', kolor: '#eab308', wartosc: 400.0, ikona: 'assets/icons/sturgeon.png', szansa_procent: 1 },
  { przedmiot_id: 9, nazwa: 'Ryba Otchłani', rzadkosc: 'ULTRA MEGA NIESAMOWITA', rzadkosc_kod: 'ultra', kolor: '#22d3ee', wartosc: 25000.0, ikona: 'assets/icons/void_fish.png', szansa_procent: 0.001 },
  { przedmiot_id: 10, nazwa: 'Cukierkowa Rybka', rzadkosc: 'Mityczna', rzadkosc_kod: 'mityczna', kolor: '#a855f7', wartosc: 90.0, ikona: 'assets/icons/candy_fish.png', szansa_procent: 3 },
]);

const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;

let styleInjected = false;

function injectStyles() {
  if (styleInjected || typeof document === 'undefined') { return; }
  const linked = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
    .some((link) => String(link.getAttribute('href') || '').includes('fishing-scene.css'));

  if (!linked) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = STYLE_URL.href; link.dataset.fishingScene = '';
    document.head.appendChild(link);
  }
  styleInjected = true;
}

const money = (value) => Number(value || 0).toFixed(2).replace('.', ',');
const moneyOrDash = (value) => (value === undefined || value === null ? '—' : money(value) + ' monet');
const safeColor = (value) => (HEX_COLOR.test(String(value || '')) ? String(value) : '#22d3ee');

function reelItem(fish) {
  return {
    przedmiot_id: Number(fish.przedmiot_id),
    nazwa: String(fish.nazwa || ''),
    rzadkosc: String(fish.rzadkosc || ''),
    rzadkosc_kod: String(fish.rzadkosc_kod || ''),
    kolor: safeColor(fish.kolor),
    wartosc: Number(fish.wartosc || 0),
    ikona: String(fish.ikona || ''),
  };
}

/** Payload w kształcie api/fish.php (z lokalnym `reel`) — tryb demo/offline. */
export function buildDemoPayload(fish = null) {
  const winner = fish || DEMO_FISH[Math.floor(Math.random() * DEMO_FISH.length)];
  const length = 40;
  const winnerIndex = 8 + Math.floor(Math.random() * 24);
  const reel = Array.from({ length }, () => reelItem(
    DEMO_FISH[Math.floor(Math.random() * (DEMO_FISH.length - 1))] || DEMO_FISH[0]
  ));

  reel[winnerIndex] = reelItem(winner);

  return {
    success: true,
    rzut: { id: 0, koszt: 10 },
    wedka: { id: 0, nazwa: 'Wędka demo', koszt_uzycia: 10, zarzuty_pozostale: 9 },
    przedmiot: { ekwipunek_id: 0, ...winner },
    saldo_przed: 1000,
    saldo_po: 990,
    reel,
    reel_dlugosc: length,
    reel_indeks_wygranej: winnerIndex,
    message: 'Złowiono: ' + winner.nazwa + ' (' + winner.rzadkosc + ')!',
  };
}

export class FishingScene extends HTMLElement {
  static get observedAttributes() {
    return ['rod-id', 'rod-name', 'cost', 'casts', 'label', 'api-base', 'token-key'];
  }

  #api;
  #phase = PHASES.IDLE;
  #rodId = null;
  #run = null;
  #runPromise = null;
  #width = 0;
  #spot = fishingSpot();
  #weatherTimer;
  #visibility = new IntersectionObserver((entries) => {
    const entry = entries.at(-1);
    if (!entry) return;
    clearInterval(this.#weatherTimer);
    if (entry.isIntersecting) {
      this.#weatherTimer = setInterval(() => {
        if (!document.hidden && !this.reduced && this.#width) {
          drawWeather(this.refs.weather.getContext('2d'), this.#width, this.#spot, performance.now() / 1000);
        }
      }, 50);
    }
  });
  #resize = new ResizeObserver(() => this.#resizeScene());

  connectedCallback() {
    if (!this.refs) {
      this.innerHTML = TEMPLATE;
      this.stage = this.querySelector('.fs-stage');
      this.refs = {};
      for (const element of this.querySelectorAll('[data-ref]')) {
        this.refs[element.dataset.ref] = element;
      }
      this.#bindEvents();
    }
    injectStyles();
    this.#resize.observe(this.refs.view);
    this.#visibility.observe(this.refs.view);
    this.#api = this.#createApi();
    this.#syncLabels();
    this.#resetToIdle();
  }

  disconnectedCallback() {
    this.#resize.disconnect();
    this.#visibility.disconnect();
    clearInterval(this.#weatherTimer);
    this.#abort();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === 'rod-id') this.#rodId = newValue ? Number(newValue) : null;
    if (!this.refs) return;
    if (name === 'api-base' || name === 'token-key') this.#api = this.#createApi();
    this.#syncLabels();
  }

  #createApi() {
    return createApi({
      baseUrl: this.getAttribute('api-base') ?? undefined,
      tokenKey: this.getAttribute('token-key'),
    });
  }

  #resizeScene() {
    const { width, height } = this.refs.view.getBoundingClientRect();
    if (!width || !height) return;
    const density = Math.min(window.devicePixelRatio, 2);
    this.#width = 400 * width / height;
    for (const canvas of [this.refs.lake, this.refs.weather, this.refs.rig]) {
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      canvas.getContext('2d').scale(canvas.width / this.#width, canvas.height / 400);
    }
    drawLake(this.refs.lake.getContext('2d'), this.#width, this.#spot);
    this.refs.spot.textContent = this.#spot.name;
    drawRig(this.refs.rig.getContext('2d'), this.#width, this.#spot.accent);
  }

  #bindEvents() {
    this.refs.castBtn.addEventListener('click', () => this.#onCastClick());
    this.refs.closeBtn.addEventListener('click', () => this.#closeReveal());
    this.refs.sellBtn.addEventListener('click', () => {
      const entryId = this.#run?.entryId;
      this.#closeReveal(false);
      this.dispatchEvent(new CustomEvent('inventoryrequest', { detail: entryId }));
    });
    this.refs.revealBackdrop.addEventListener('click', () => this.#closeReveal());
    this.refs.againBtn.addEventListener('click', () => this.#again());
    this.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { this.#closeReveal(); }
    });
  }

  #syncLabels() {
    const casts = this.getAttribute('casts');
    const cost = this.getAttribute('cost');
    this.refs.cost.textContent = this.getAttribute('rod-name') || '';
    this.refs.count.textContent = casts !== null ? castsLabel(casts) : cost ? money(cost) + ' monet za zarzut' : '';
    if (this.#phase === PHASES.IDLE) this.refs.castBtn.textContent = this.getAttribute('label') || BUTTON_TEXT.idle;
  }

  #setPhase(phase) {
    this.#phase = phase;
    this.stage.dataset.phase = phase;
    this.refs.status.textContent = STATUS_TEXT[phase] || '';

    const label = this.getAttribute('label');

    this.refs.castBtn.textContent = (phase === PHASES.IDLE && label)
      ? label
      : (BUTTON_TEXT[phase] || BUTTON_TEXT.idle);
    this.refs.castBtn.disabled = phase !== PHASES.IDLE;
    this.dispatchEvent(new CustomEvent('phasechange', { detail: { phase }, bubbles: true }));
  }

  get phase() { return this.#phase; }
  get busy() { return this.#run !== null; }
  get rodId() { return this.#rodId; }
  get reduced() { return this.hasAttribute('reduced') || matchMedia('(prefers-reduced-motion: reduce)').matches; }
  get demoMode() { return this.hasAttribute('demo'); }

  select(rodId, meta = {}) {
    const spot = fishingSpot(meta.ikona);
    if (this.#spot.key !== spot.key) {
      this.#spot = spot;
      this.#resizeScene();
    }
    if (rodId == null || rodId === '') this.removeAttribute('rod-id');
    else this.setAttribute('rod-id', String(rodId));
    if (meta.nazwa !== undefined) { this.setAttribute('rod-name', String(meta.nazwa)); }
    if (meta.koszt !== undefined) { this.setAttribute('cost', String(meta.koszt)); }
    if (meta.zarzuty !== undefined) { this.setAttribute('casts', String(meta.zarzuty)); }
    return this;
  }

  cast(rodId = this.#rodId) {
    return this.#start(() => {
      if (!Number.isInteger(Number(rodId)) || Number(rodId) <= 0) {
        throw new ApiError('Nie wybrano wędki.', 'missing_field', 0);
      }
      return this.#api.cast(rodId);
    });
  }

  play(payload) {
    return this.#start(() => payload);
  }

  reset() {
    this.#abort();
    this.#resetToIdle();
  }

  #abort() {
    const run = this.#run;
    if (!run) return;
    this.#run = null;
    cancelAnimationFrame(run.frame);
    run.finish?.();
    run.close?.();
  }

  #start(load) {
    if (this.busy) return Promise.resolve(null);
    const run = {
      start: performance.now(),
      duration: TIMINGS.spinMin + Math.random() * (TIMINGS.spinMax - TIMINGS.spinMin),
      reduced: this.reduced,
    };
    this.#run = run;
    this.#runPromise = this.#sequence(run, load);
    return this.#runPromise;
  }

  async #sequence(run, load) {
    this.#setPhase(PHASES.REQUESTING);
    const animation = new Promise(resolve => {
      run.finish = resolve;
      run.frame = requestAnimationFrame(now => this.#animate(run, now));
    });
    try {
      const payload = await load();
      if (this.#run !== run) return null;
      const fish = validateFishPayload(payload);
      run.icon = renderStrip(this.refs.strip, payload, fish);
      moveStrip(this.refs.strip, run.reduced ? 1 : 0);
      run.ready = true;
      await animation;
      if (this.#run !== run) return null;

      this.#fillCard(payload, fish);
      run.entryId = fish.ekwipunek_id;
      this.refs.sellBtn.hidden = !Number(run.entryId) || this.demoMode;
      this.refs.reveal.hidden = false;
      const closed = new Promise(resolve => { run.close = resolve; });
      this.#setPhase(PHASES.REVEAL);
      this.refs.closeBtn.focus({ preventScroll: true });
      this.dispatchEvent(new CustomEvent('catch', { detail: { payload, fish }, bubbles: true }));
      const focusCast = await closed;
      if (this.#run !== run) return null;
      this.#resetToIdle();
      if (focusCast !== false) this.refs.castBtn.focus({ preventScroll: true });
      return payload;
    } catch (error) {
      if (this.#run !== run) return null;
      this.#fail(error);
      throw error;
    } finally {
      if (this.#run === run) this.#abort();
    }
  }

  #animate(run, now) {
    const elapsed = Math.max(0, now - run.start) / (run.reduced ? TIMINGS.reducedScale : 1);
    if (!run.landed && elapsed >= TIMINGS.landing) {
      run.landed = true;
      this.refs.status.textContent = this.refs.castBtn.textContent = 'Czekam na branie…';
      this.dispatchEvent(new CustomEvent('splash'));
    }
    if (run.ready && run.spinStart === undefined && elapsed >= TIMINGS.requesting) {
      run.spinStart = elapsed;
      this.#setPhase(PHASES.SPINNING);
    }
    const haul = run.spinStart === undefined ? 0 : Math.min(1, (elapsed - run.spinStart) / run.duration);
    if (!run.reduced) {
      drawRig(this.refs.rig.getContext('2d'), this.#width, this.#spot.accent, elapsed, haul, run.icon);
      if (haul > 0) {
        const index = moveStrip(this.refs.strip, haul);
        if (index !== run.lastIndex) {
          run.lastIndex = index;
          this.dispatchEvent(new CustomEvent('reeltick'));
        }
      }
    }
    if (haul === 1) run.finish();
    else run.frame = requestAnimationFrame(time => this.#animate(run, time));
  }

  #closeReveal(focusCast = true) {
    if (this.#run?.close) this.#run.close(focusCast);
    else if (this.#phase === PHASES.ERROR) this.#resetToIdle();
  }

  async #again() {
    this.#closeReveal();
    await this.#runPromise;
    this.#onCastClick();
  }

  #onCastClick() {
    if (this.busy || this.#phase !== PHASES.IDLE) return;
    if (this.demoMode) {
      this.play(buildDemoPayload()).catch(() => {});
      return;
    }
    const request = new CustomEvent('castrequest', {
      detail: { rodId: this.#rodId }, bubbles: true, cancelable: true,
    });
    if (this.dispatchEvent(request) && this.#rodId !== null) {
      this.cast().catch(() => {});
    }
  }

  #resetToIdle() {
    this.refs.reveal.hidden = true;
    this.refs.error.hidden = true;
    this.refs.card.hidden = false;
    this.refs.strip.replaceChildren();
    drawRig(this.refs.rig.getContext('2d'), this.#width, this.#spot.accent);
    this.#setPhase(PHASES.IDLE);
  }

  #fillCard(payload, fish) {
    const refs = this.refs;
    const color = safeColor(fish.kolor);
    const icon = safeIcon(fish);
    const casts = payload.wedka ? payload.wedka.zarzuty_pozostale : undefined;

    refs.card.style.setProperty('--fs-rarity', color);
    refs.cardKicker.textContent = payload.wedka && payload.wedka.nazwa ? 'Złowiono • ' + payload.wedka.nazwa : 'Złowiono';
    if (icon) refs.cardIcon.src = icon;
    else refs.cardIcon.removeAttribute('src');
    refs.cardIcon.hidden = icon === '';
    refs.cardIcon.alt = icon === '' ? '' : String(fish.nazwa || '');
    refs.cardName.textContent = String(fish.nazwa || '');
    refs.cardRarity.textContent = String(fish.rzadkosc || '');
    refs.cardValue.textContent = moneyOrDash(fish.wartosc);
    refs.cardCasts.textContent = casts === undefined ? '—' : castsLabel(casts);

    if (casts !== undefined) { this.setAttribute('casts', String(casts)); }
  }

  #fail(error) {
    const kod = (error && error.kod) || 'error';
    const message = (error && error.message) || 'Nieznany błąd.';
    const box = this.refs.error;
    const close = document.createElement('button');

    this.#setPhase(PHASES.ERROR);
    box.replaceChildren(document.createTextNode(message + ' '));
    close.type = 'button'; close.className = 'fs-btn fs-btn--ghost'; close.textContent = 'Zamknij';
    close.addEventListener('click', () => this.#closeReveal());
    box.appendChild(close);
    this.refs.card.hidden = true;
    box.hidden = false;
    this.refs.reveal.hidden = false;
    close.focus({ preventScroll: true });
    this.dispatchEvent(new CustomEvent('error', {
      detail: { kod, message, status: (error && error.status) || 0 },
      bubbles: true,
    }));
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('fishing-scene')) {
  customElements.define('fishing-scene', FishingScene);
}
