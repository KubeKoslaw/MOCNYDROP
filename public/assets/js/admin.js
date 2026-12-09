const money = value => Number(value ?? 0).toFixed(2).replace('.', ',');
const integer = value => new Intl.NumberFormat('pl-PL').format(Number(value ?? 0));
const rtp = value => `${Number(value ?? 0).toFixed(2)}×`;

function element(tag, className = '', content = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  append(node, content);
  return node;
}

function append(parent, content) {
  if (content === null || content === undefined) return;
  if (Array.isArray(content)) {
    content.forEach(item => append(parent, item));
  } else if (content instanceof Node) {
    parent.appendChild(content);
  } else {
    parent.appendChild(document.createTextNode(String(content)));
  }
}

function actionButton(label, style, handler, accessibleName = label) {
  const button = element('button', `btn btn-sm ${style}`, label);
  button.type = 'button';
  button.setAttribute('aria-label', accessibleName);
  button.addEventListener('click', handler);
  return button;
}

function badge(label, style = '') {
  return element('span', `admin-badge ${style}`.trim(), label);
}

function primarySecondary(primary, secondary = null) {
  return [
    element('strong', 'admin-primary-text', primary || '—'),
    secondary ? element('span', 'admin-secondary-text', secondary) : null,
  ];
}

function tableMessage(tbody, colspan, message) {
  const row = element('tr');
  const cell = element('td', 'admin-empty', message);
  cell.colSpan = colspan;
  row.appendChild(cell);
  tbody.replaceChildren(row);
}

function renderRows(tbody, rows, columns, emptyMessage) {
  if (!rows.length) {
    tableMessage(tbody, columns.length, emptyMessage);
    return;
  }

  const fragments = document.createDocumentFragment();
  rows.forEach(row => {
    const tr = element('tr');
    columns.forEach((column, index) => {
      const cell = element(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      else cell.dataset.label = column.label;
      append(cell, column.render(row));
      tr.appendChild(cell);
    });
    fragments.appendChild(tr);
  });
  tbody.replaceChildren(fragments);
}

class AdminPanel {
  constructor(app) {
    this.app = app;
    this.section = document.getElementById('arena-admin');
    this.navItem = document.getElementById('nav-admin-item');
    this.isAdmin = false;
    this.generation = 0;
    this.requestSerial = { users: 0, cases: 0, monitoring: 0 };
    this.loaded = { users: false, cases: false, monitoring: false };
    this.currentTab = 'users';
    this.users = [];
    this.cases = [];
    this.catalog = [];
    this.rarities = new Map();
    this.pool = [];
    this.editingCaseId = null;
  }

  init() {
    this.bindTabs();
    this.bindUsers();
    this.bindCases();
    this.bindMonitoring();
    this.reset();
    this.setSession(this.app.user);
  }

  bindTabs() {
    const tabs = [...document.querySelectorAll('[data-admin-tab]')];
    tabs.forEach(tab => {
      tab.addEventListener('click', () => this.selectTab(tab.dataset.adminTab));
      tab.addEventListener('keydown', event => {
        if (event.isComposing) return;
        const current = tabs.indexOf(tab);
        let next = null;
        if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
        if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        if (next === null) return;
        event.preventDefault();
        this.selectTab(tabs[next].dataset.adminTab);
        tabs[next].focus();
      });
    });
  }

  selectTab(name) {
    this.currentTab = name;
    document.querySelectorAll('[data-admin-tab]').forEach(tab => {
      const selected = tab.dataset.adminTab === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    document.querySelectorAll('[data-admin-panel]').forEach(panel => {
      panel.hidden = panel.dataset.adminPanel !== name;
    });
    if (this.isAdmin && this.app.currentMode === 'admin') void this.loadTab(name);
  }

  setMode(mode) {
    this.section.hidden = !this.isAdmin || mode !== 'admin';
    if (this.isAdmin && mode === 'admin') void this.loadTab(this.currentTab);
  }

  setSession(user) {
    const admin = String(user?.rola || '').toLowerCase() === 'admin';
    const changed = admin !== this.isAdmin;
    this.isAdmin = admin;
    this.navItem.hidden = !admin;
    this.section.hidden = !admin || this.app.currentMode !== 'admin';

    if (!admin) {
      this.reset();
      if (this.app.currentMode === 'admin') this.app.switchMode('fish');
      return;
    }

    if (changed) this.reset();
    this.setMode(this.app.currentMode);
  }

  reset() {
    this.generation += 1;
    this.loaded = { users: false, cases: false, monitoring: false };
    this.users = [];
    this.cases = [];
    this.catalog = [];
    this.rarities = new Map();
    document.getElementById('admin-user-search')?.reset();
    document.getElementById('admin-monitoring-form')?.reset();
    this.resetCaseForm();
    ['users', 'cases', 'monitoring'].forEach(key => this.setStatus(key, ''));
    tableMessage(document.getElementById('admin-users-tbody'), 6, 'Wyszukaj użytkowników, aby zobaczyć wyniki.');
    tableMessage(document.getElementById('admin-cases-tbody'), 5, 'Otwórz zakładkę, aby wczytać skrzynki.');
    tableMessage(document.getElementById('admin-alerts-tbody'), 4, 'Brak danych monitoringu.');
    tableMessage(document.getElementById('admin-types-tbody'), 5, 'Brak danych.');
    tableMessage(document.getElementById('admin-rarities-tbody'), 2, 'Brak danych.');
    tableMessage(document.getElementById('admin-wins-tbody'), 4, 'Brak danych.');
    tableMessage(document.getElementById('admin-audit-tbody'), 4, 'Brak danych.');
    document.getElementById('admin-stats-cards').replaceChildren();
    document.getElementById('admin-alerts-scope').textContent = '';
    document.getElementById('admin-audit-scope').textContent = '';
    document.getElementById('admin-monitoring-window-label').textContent = 'Statystyki, wygrane i wszystkie alerty: ostatnie 500 zdarzeń. Dziennik audytowy: niezależny limit 50 najnowszych wpisów.';
    this.selectTab('users');
  }

  setStatus(key, message, type = '') {
    const status = document.getElementById(`admin-${key}-status`);
    status.textContent = message;
    status.className = `admin-status ${type}`.trim();
    status.setAttribute('role', type === 'error' ? 'alert' : 'status');
  }

  beginRequest(key) {
    this.requestSerial[key] += 1;
    return { generation: this.generation, serial: this.requestSerial[key] };
  }

  requestIsCurrent(key, request) {
    return this.isAdmin && this.generation === request.generation && this.requestSerial[key] === request.serial;
  }

  async loadTab(name) {
    if (name === 'users' && !this.loaded.users) await this.loadUsers();
    if (name === 'cases' && !this.loaded.cases) await this.loadCases();
    if (name === 'monitoring' && !this.loaded.monitoring) await this.loadMonitoring();
  }

  bindUsers() {
    document.getElementById('admin-user-search').addEventListener('submit', event => {
      event.preventDefault();
      void this.loadUsers();
    });
  }

  async loadUsers() {
    if (!this.isAdmin) return;
    const request = this.beginRequest('users');
    const query = document.getElementById('admin-user-query').value.trim();
    const limit = document.getElementById('admin-user-limit').value;
    const params = new URLSearchParams({ q: query, limit });
    this.setStatus('users', 'Wczytywanie użytkowników…');
    if (!this.users.length) tableMessage(document.getElementById('admin-users-tbody'), 6, 'Wczytywanie użytkowników…');

    try {
      const data = await this.app.api.fetch(`admin/uzytkownicy.php?${params}`);
      if (!this.requestIsCurrent('users', request)) return;
      this.users = Array.isArray(data.uzytkownicy) ? data.uzytkownicy : [];
      this.loaded.users = true;
      this.renderUsers();
      this.setStatus('users', this.users.length
        ? `Znaleziono ${this.users.length} ${this.users.length === 1 ? 'konto' : 'kont'}.`
        : 'Brak kont spełniających kryteria.', this.users.length ? 'success' : '');
    } catch (error) {
      if (!this.requestIsCurrent('users', request)) return;
      this.setStatus('users', error.message, 'error');
      if (!this.users.length) tableMessage(document.getElementById('admin-users-tbody'), 6, 'Nie udało się wczytać użytkowników.');
    }
  }

  renderUsers() {
    const columns = [
      { label: 'Użytkownik', render: user => primarySecondary(user.login, `ID: ${user.id}`) },
      { label: 'Konto', render: user => [
        element('div', '', [badge(user.rola === 'admin' ? 'Administrator' : 'Gracz'), ' ', badge(user.zablokowany ? 'Zablokowane' : 'Aktywne', user.zablokowany ? 'danger' : 'success')]),
        element('span', 'admin-secondary-text', user.email || 'Brak adresu e-mail'),
      ] },
      { label: 'Saldo', render: user => primarySecondary(`${money(user.saldo)} ${user.waluta || 'monety'}`) },
      { label: 'Aktywność', render: user => primarySecondary(
        user.ostatnia_aktywnosc || 'Brak losowań',
        `${integer(user.liczba_losowan)} losowań · ${integer(user.przedmioty)} przedmiotów`,
      ) },
      { label: 'RTP', render: user => primarySecondary(rtp(user.rtp)) },
      { label: 'Działania', render: user => this.userActions(user) },
    ];
    renderRows(document.getElementById('admin-users-tbody'), this.users, columns, 'Brak kont spełniających kryteria.');
  }

  userActions(user) {
    const container = element('div', 'admin-actions');
    const form = element('form', 'admin-user-balance');
    form.action = 'api/admin/uzytkownicy.php';
    form.method = 'post';
    form.setAttribute('aria-label', `Korekta salda konta ${user.login}`);

    const field = element('div', 'admin-field');
    const inputId = `admin-balance-${user.id}`;
    const label = element('label', '', 'Kwota (+/−)');
    label.htmlFor = inputId;
    const input = element('input');
    input.id = inputId;
    input.name = 'kwota';
    input.type = 'number';
    input.step = '0.01';
    input.required = true;
    input.inputMode = 'decimal';
    input.addEventListener('input', () => input.setCustomValidity(''));
    field.append(label, input);

    const submit = element('button', 'btn btn-sm btn-secondary', 'Zastosuj');
    submit.type = 'submit';
    submit.name = 'koryguj';
    submit.setAttribute('aria-label', `Zastosuj korektę salda dla ${user.login}`);
    form.append(field, submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void this.correctBalance(user, input, form, event.submitter || submit);
    });
    container.appendChild(form);

    if (user.rola === 'admin') {
      container.appendChild(element('span', 'admin-secondary-text', 'Blokada kont administratorów jest niedozwolona.'));
    } else {
      const blocked = Boolean(user.zablokowany);
      container.appendChild(actionButton(
        blocked ? 'Odblokuj' : 'Zablokuj',
        blocked ? 'btn-secondary' : 'btn-danger',
        event => void this.changeUserBlock(user, event.currentTarget),
        `${blocked ? 'Odblokuj' : 'Zablokuj'} konto ${user.login}`,
      ));
    }
    return container;
  }

  async correctBalance(user, input, form, button) {
    const amount = Number(input.value);
    if (!Number.isFinite(amount) || Math.abs(amount) < 0.01) {
      input.setCustomValidity('Wpisz niezerową kwotę, co najmniej 0,01 lub −0,01.');
      input.reportValidity();
      input.focus();
      return;
    }

    const direction = amount > 0 ? 'dodać' : 'odjąć';
    if (!window.confirm(`Potwierdź: chcesz ${direction} ${money(Math.abs(amount))} monet na koncie „${user.login}”. Obecne saldo: ${money(user.saldo)}.`)) return;

    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    this.setStatus('users', `Zapisywanie korekty salda konta ${user.login}…`);
    try {
      const data = await this.app.api.fetch('admin/uzytkownicy.php', {
        method: 'POST',
        body: { akcja: 'saldo', user_id: user.id, kwota: amount },
      });
      if (!this.isAdmin) return;
      this.app.notify(data.message || 'Saldo zostało skorygowane.', 'success');
      if (Number(this.app.user?.id) === Number(user.id)) this.app.setSaldo(data.saldo);
      await this.loadUsers();
    } catch (error) {
      if (this.isAdmin) this.setStatus('users', error.message, 'error');
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  }

  async changeUserBlock(user, button) {
    const blocked = Boolean(user.zablokowany);
    const action = blocked ? 'odblokuj' : 'ban';
    const verb = blocked ? 'odblokowanie' : 'zablokowanie';
    if (!window.confirm(`Potwierdź ${verb} konta „${user.login}” (ID ${user.id}).`)) return;

    button.disabled = true;
    this.setStatus('users', `${blocked ? 'Odblokowywanie' : 'Blokowanie'} konta ${user.login}…`);
    try {
      const data = await this.app.api.fetch('admin/uzytkownicy.php', {
        method: 'POST',
        body: { akcja: action, user_id: user.id },
      });
      if (!this.isAdmin) return;
      this.app.notify(data.message || 'Zaktualizowano konto.', 'success');
      await this.loadUsers();
    } catch (error) {
      if (this.isAdmin) this.setStatus('users', error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  bindCases() {
    document.getElementById('admin-case-new').addEventListener('click', () => {
      this.resetCaseForm();
      document.getElementById('admin-case-name').focus();
    });
    document.getElementById('admin-case-cancel').addEventListener('click', () => this.resetCaseForm());
    document.getElementById('admin-case-add-item').addEventListener('click', () => this.addPoolItem());
    document.getElementById('admin-case-item').addEventListener('change', () => this.updateDefaultWeightHint());
    document.getElementById('admin-case-weight').addEventListener('input', event => event.currentTarget.setCustomValidity(''));
    document.getElementById('admin-case-form').addEventListener('submit', event => {
      event.preventDefault();
      void this.saveCase(event.submitter || document.getElementById('admin-case-save'));
    });
  }

  async loadCases() {
    if (!this.isAdmin) return;
    const request = this.beginRequest('cases');
    this.setStatus('cases', 'Wczytywanie skrzynek i katalogu…');
    if (!this.cases.length) tableMessage(document.getElementById('admin-cases-tbody'), 5, 'Wczytywanie skrzynek…');

    try {
      const [caseData, catalogData] = await Promise.all([
        this.app.api.fetch('admin/skrzynki.php'),
        this.app.api.fetch('katalog.php', { auth: false }),
      ]);
      if (!this.requestIsCurrent('cases', request)) return;
      this.cases = Array.isArray(caseData.skrzynki) ? caseData.skrzynki : [];
      this.catalog = Array.isArray(catalogData.przedmioty) ? catalogData.przedmioty : [];
      this.rarities = new Map((catalogData.rzadkosci || []).map(rarity => [rarity.kod, rarity]));
      this.loaded.cases = true;
      this.populateCatalog();
      this.renderCases();
      this.setStatus('cases', `Wczytano ${this.cases.length} skrzynek i ${this.catalog.length} przedmiotów katalogu.`, 'success');
    } catch (error) {
      if (!this.requestIsCurrent('cases', request)) return;
      this.setStatus('cases', error.message, 'error');
      if (!this.cases.length) tableMessage(document.getElementById('admin-cases-tbody'), 5, 'Nie udało się wczytać skrzynek.');
    }
  }

  populateCatalog() {
    const select = document.getElementById('admin-case-item');
    const selected = Number(select.value);
    const options = this.catalog.map(item => {
      const option = element('option', '', `${item.nazwa} — ${item.rzadkosc} (ID ${item.przedmiot_id})`);
      option.value = String(item.przedmiot_id);
      return option;
    });
    select.replaceChildren(...options);
    if (this.catalog.some(item => Number(item.przedmiot_id) === selected)) select.value = String(selected);
    this.updateDefaultWeightHint();
  }

  updateDefaultWeightHint() {
    const id = Number(document.getElementById('admin-case-item').value);
    const item = this.catalog.find(entry => Number(entry.przedmiot_id) === id);
    const rarity = this.rarities.get(item?.rzadkosc_kod);
    const input = document.getElementById('admin-case-weight');
    input.value = '';
    input.placeholder = rarity ? `Domyślnie: ${rarity.waga_domyslna}` : '';
  }

  addPoolItem() {
    const select = document.getElementById('admin-case-item');
    const id = Number(select.value);
    const item = this.catalog.find(entry => Number(entry.przedmiot_id) === id);
    if (!item) {
      this.setStatus('cases', 'Wybierz przedmiot z katalogu.', 'error');
      select.focus();
      return;
    }
    if (this.pool.some(entry => entry.przedmiot_id === id)) {
      this.setStatus('cases', `Przedmiot „${item.nazwa}” jest już w puli. Zmień jego wagę na liście.`, 'error');
      select.focus();
      return;
    }

    const weightInput = document.getElementById('admin-case-weight');
    const weight = weightInput.value.trim() === '' ? null : Number(weightInput.value);
    if (weight !== null && (!Number.isFinite(weight) || weight <= 0)) {
      weightInput.setCustomValidity('Waga musi być dodatnią liczbą albo pole musi być puste.');
      weightInput.reportValidity();
      weightInput.focus();
      return;
    }

    this.pool.push({
      przedmiot_id: id,
      waga: weight,
      nazwa: item.nazwa,
      rzadkosc: item.rzadkosc,
    });
    this.renderPool();
    this.setStatus('cases', `Dodano „${item.nazwa}” do puli.`, 'success');
  }

  renderPool() {
    const list = document.getElementById('admin-case-pool');
    const items = this.pool.map((entry, index) => {
      const item = this.catalog.find(candidate => Number(candidate.przedmiot_id) === Number(entry.przedmiot_id));
      const name = entry.nazwa || item?.nazwa || `Przedmiot ${entry.przedmiot_id}`;
      const rarity = entry.rzadkosc || item?.rzadkosc || 'nieznana rzadkość';
      const li = element('li', 'admin-pool-item');
      const description = element('div', '', primarySecondary(name, `ID ${entry.przedmiot_id} · ${rarity}`));
      const field = element('div', 'admin-field');
      const inputId = `admin-pool-weight-${entry.przedmiot_id}`;
      const label = element('label', '', 'Waga');
      label.htmlFor = inputId;
      const input = element('input');
      input.id = inputId;
      input.name = `waga_${entry.przedmiot_id}`;
      input.type = 'number';
      input.min = '0.000001';
      input.step = 'any';
      input.inputMode = 'decimal';
      input.value = entry.waga ?? '';
      const defaultWeight = this.rarities.get(item?.rzadkosc_kod)?.waga_domyslna;
      input.placeholder = defaultWeight === undefined ? '' : `Domyślnie: ${defaultWeight}`;
      input.setAttribute('aria-label', `Waga przedmiotu ${name}; puste pole używa wagi domyślnej`);
      input.addEventListener('input', () => {
        input.setCustomValidity('');
        this.pool[index].waga = input.value.trim() === '' ? null : Number(input.value);
      });
      field.append(label, input);
      const remove = actionButton('Usuń', 'btn-ghost', () => {
        this.pool.splice(index, 1);
        this.renderPool();
      }, `Usuń ${name} z puli`);
      li.append(description, field, remove);
      return li;
    });
    list.replaceChildren(...items);
    document.getElementById('admin-case-pool-empty').hidden = this.pool.length > 0;
  }

  resetCaseForm() {
    const form = document.getElementById('admin-case-form');
    if (!form) return;
    form.reset();
    this.editingCaseId = null;
    this.pool = [];
    document.getElementById('admin-case-id').value = '';
    document.getElementById('admin-case-price').value = '0';
    document.getElementById('admin-case-order').value = '0';
    document.getElementById('admin-case-active').checked = true;
    document.getElementById('admin-case-form-title').textContent = 'Nowa skrzynka';
    document.getElementById('admin-case-save').textContent = 'Utwórz skrzynkę';
    document.getElementById('admin-case-cancel').hidden = true;
    this.renderPool();
    this.updateDefaultWeightHint();
  }

  editCase(caseId) {
    const caseItem = this.cases.find(entry => Number(entry.id) === Number(caseId));
    if (!caseItem) return;
    this.editingCaseId = caseItem.id;
    document.getElementById('admin-case-id').value = String(caseItem.id);
    document.getElementById('admin-case-name').value = caseItem.nazwa || '';
    document.getElementById('admin-case-price').value = String(caseItem.cena ?? 0);
    document.getElementById('admin-case-order').value = String(caseItem.kolejnosc ?? 0);
    document.getElementById('admin-case-icon').value = String(caseItem.ikona || '').split('/').pop();
    document.getElementById('admin-case-description').value = caseItem.opis || '';
    document.getElementById('admin-case-active').checked = Boolean(caseItem.aktywna);
    this.pool = (caseItem.przedmioty || []).map(item => ({
      przedmiot_id: Number(item.przedmiot_id),
      waga: item.waga_niestandardowa === null || item.waga_niestandardowa === undefined ? null : Number(item.waga_niestandardowa),
      nazwa: item.nazwa,
      rzadkosc: item.rzadkosc,
    }));
    document.getElementById('admin-case-form-title').textContent = `Edycja: ${caseItem.nazwa}`;
    document.getElementById('admin-case-save').textContent = 'Zapisz zmiany';
    document.getElementById('admin-case-cancel').hidden = false;
    this.renderPool();
    this.setStatus('cases', `Edytujesz skrzynkę „${caseItem.nazwa}”.`);
    const form = document.getElementById('admin-case-form');
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('admin-case-name').focus();
  }

  async saveCase(button) {
    if (!this.pool.length) {
      this.setStatus('cases', 'Dodaj co najmniej jeden przedmiot do puli przed zapisaniem.', 'error');
      document.getElementById('admin-case-item').focus();
      return;
    }

    const invalidWeight = this.pool.find(entry => entry.waga !== null && (!Number.isFinite(entry.waga) || entry.waga <= 0));
    if (invalidWeight) {
      this.setStatus('cases', 'Każda waga musi być dodatnią liczbą albo pustym polem.', 'error');
      document.getElementById(`admin-pool-weight-${invalidWeight.przedmiot_id}`)?.focus();
      return;
    }

    const editing = this.editingCaseId !== null;
    const body = {
      akcja: editing ? 'edycja' : 'utworz',
      nazwa: document.getElementById('admin-case-name').value.trim(),
      cena: Number(document.getElementById('admin-case-price').value),
      kolejnosc: Number(document.getElementById('admin-case-order').value),
      ikona: document.getElementById('admin-case-icon').value.trim(),
      opis: document.getElementById('admin-case-description').value.trim(),
      aktywna: document.getElementById('admin-case-active').checked,
      przedmioty: this.pool.map(entry => ({ przedmiot_id: entry.przedmiot_id, waga: entry.waga })),
    };
    if (editing) body.skrzynka_id = this.editingCaseId;

    button.disabled = true;
    const form = document.getElementById('admin-case-form');
    form.setAttribute('aria-busy', 'true');
    this.setStatus('cases', editing ? 'Zapisywanie zmian w skrzynce…' : 'Tworzenie skrzynki…');
    try {
      const data = await this.app.api.fetch('admin/skrzynki.php', { method: 'POST', body });
      if (!this.isAdmin) return;
      this.app.notify(data.message || 'Zapisano skrzynkę.', 'success');
      this.resetCaseForm();
      await Promise.allSettled([this.loadCases(), this.app.loadCases()]);
    } catch (error) {
      if (this.isAdmin) this.setStatus('cases', error.message, 'error');
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  }

  async toggleCase(caseItem, button) {
    const enable = !caseItem.aktywna;
    if (!window.confirm(`Potwierdź ${enable ? 'włączenie' : 'wyłączenie'} skrzynki „${caseItem.nazwa}”.`)) return;
    button.disabled = true;
    this.setStatus('cases', `${enable ? 'Włączanie' : 'Wyłączanie'} skrzynki ${caseItem.nazwa}…`);
    try {
      const data = await this.app.api.fetch('admin/skrzynki.php', {
        method: 'POST',
        body: { akcja: 'przelacz', skrzynka_id: caseItem.id },
      });
      if (!this.isAdmin) return;
      this.app.notify(data.message || 'Zmieniono stan skrzynki.', 'success');
      if (Number(this.editingCaseId) === Number(caseItem.id)) {
        document.getElementById('admin-case-active').checked = Boolean(data.skrzynka?.aktywna);
      }
      await Promise.allSettled([this.loadCases(), this.app.loadCases()]);
    } catch (error) {
      if (this.isAdmin) this.setStatus('cases', error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  renderCases() {
    const columns = [
      { label: 'Skrzynka', render: caseItem => primarySecondary(caseItem.nazwa, caseItem.opis || `ID ${caseItem.id}`) },
      { label: 'Cena i kolejność', render: caseItem => primarySecondary(`${money(caseItem.cena)} monet`, `Kolejność: ${caseItem.kolejnosc ?? 0} · ID ${caseItem.id}`) },
      { label: 'Stan', render: caseItem => [
        badge(caseItem.aktywna ? 'Aktywna' : 'Wyłączona', caseItem.aktywna ? 'success' : 'warning'),
        element('span', 'admin-secondary-text', caseItem.ikona || 'Bez ikony'),
      ] },
      { label: 'Pula', render: caseItem => {
        const list = element('ul', 'admin-pool-summary');
        (caseItem.przedmioty || []).forEach(item => {
          const inherited = item.waga_niestandardowa === null || item.waga_niestandardowa === undefined;
          const weight = inherited ? `${item.waga} (dziedziczona)` : item.waga_niestandardowa;
          list.appendChild(element('li', '', `${item.nazwa}: waga ${weight} (${Number(item.szansa_procent ?? 0).toFixed(3)}%)`));
        });
        return list;
      } },
      { label: 'Działania', render: caseItem => element('div', 'admin-action-row', [
        actionButton('Edytuj', 'btn-secondary', () => this.editCase(caseItem.id), `Edytuj skrzynkę ${caseItem.nazwa}`),
        actionButton(caseItem.aktywna ? 'Wyłącz' : 'Włącz', caseItem.aktywna ? 'btn-danger' : 'btn-secondary', event => void this.toggleCase(caseItem, event.currentTarget), `${caseItem.aktywna ? 'Wyłącz' : 'Włącz'} skrzynkę ${caseItem.nazwa}`),
      ]) },
    ];
    renderRows(document.getElementById('admin-cases-tbody'), this.cases, columns, 'Nie utworzono jeszcze żadnej skrzynki.');
  }

  bindMonitoring() {
    document.getElementById('admin-monitoring-form').addEventListener('submit', event => {
      event.preventDefault();
      void this.loadMonitoring();
    });
    document.querySelectorAll('[data-format]').forEach(button => {
      button.addEventListener('click', () => void this.downloadReport(button.dataset.format, button));
    });
  }

  async loadMonitoring() {
    if (!this.isAdmin) return;
    const request = this.beginRequest('monitoring');
    const windowInput = document.getElementById('admin-monitor-window');
    const windowSize = Math.min(5000, Math.max(1, Math.trunc(Number(windowInput.value) || 500)));
    const auditLimit = Number(document.getElementById('admin-monitor-limit').value) || 50;
    windowInput.value = String(windowSize);
    this.setStatus('monitoring', 'Wczytywanie monitoringu…');

    try {
      const params = new URLSearchParams({ okno: String(windowSize), limit_logu: String(auditLimit) });
      const data = await this.app.api.fetch(`admin/monitoring.php?${params}`);
      if (!this.requestIsCurrent('monitoring', request)) return;
      this.loaded.monitoring = true;
      this.renderMonitoring(data, auditLimit);
      this.setStatus('monitoring', `Zaktualizowano o ${new Date().toLocaleTimeString('pl-PL')}.`, 'success');
    } catch (error) {
      if (!this.requestIsCurrent('monitoring', request)) return;
      this.setStatus('monitoring', error.message, 'error');
    }
  }

  updateWindowLabel(windowSize, auditLimit) {
    document.getElementById('admin-monitoring-window-label').textContent = `Statystyki, wygrane i wszystkie alerty: ostatnie ${windowSize} zdarzeń. Dziennik audytowy: niezależny limit ${auditLimit} najnowszych wpisów.`;
  }

  renderMonitoring(data, auditLimit) {
    const stats = data.statystyki || {};
    const total = stats.lacznie || {};
    const windowSize = Number(data.okno?.rozmiar ?? 0);
    this.updateWindowLabel(windowSize, auditLimit);
    document.getElementById('admin-types-title').textContent = `Wyniki według trybu — ostatnie ${windowSize} zdarzeń`;
    document.getElementById('admin-rarities-title').textContent = `Rzadkości wygranych — ostatnie ${windowSize} zdarzeń`;
    document.getElementById('admin-wins-title').textContent = `Największe wygrane — ostatnie ${windowSize} zdarzeń`;
    const cards = [
      ['Losowania', integer(total.liczba_losowan)],
      ['Gracze', integer(total.liczba_graczy)],
      ['Porażki', integer(total.liczba_porazek)],
      ['Suma kosztów', `${money(total.suma_kosztow)} monet`],
      ['Bilans platformy', `${money(total.bilans_platformy)} monet`],
      ['RTP', rtp(total.rtp)],
    ];
    const cardNodes = cards.map(([label, value]) => {
      const wrapper = element('div', 'admin-stat-card');
      wrapper.append(element('dt', '', label), element('dd', '', value));
      return wrapper;
    });
    document.getElementById('admin-stats-cards').replaceChildren(...cardNodes);

    const thresholds = data.progi_alertow || {};
    document.getElementById('admin-alerts-scope').textContent = `Serie rzadkich trafień i wysokie RTP: wspólne okno ostatnich ${windowSize} zdarzeń. Próg serii: ${thresholds.dlugosc_serii ?? '—'} trafienia; RTP: minimum ${thresholds.min_losowan ?? '—'} losowań i próg ${thresholds.rtp_prog ?? '—'}×.`;
    const alerts = Array.isArray(data.alerty) ? data.alerty : [];
    renderRows(document.getElementById('admin-alerts-tbody'), alerts, [
      { label: 'Gracz', render: alert => primarySecondary(alert.login, `ID ${alert.user_id}`) },
      { label: 'Typ', render: alert => badge(alert.typ_alertu === 'seria_wygranych' ? 'Seria wygranych' : 'Wysokie RTP', 'warning') },
      { label: 'Wartość', render: alert => primarySecondary(alert.typ_alertu === 'wysokie_rtp' ? rtp(alert.wartosc) : `${integer(alert.wartosc)} trafień`) },
      { label: 'Szczegóły', render: alert => element('span', 'admin-alert-details', alert.szczegoly || '—') },
    ], 'Brak alertów dla wybranych progów i zakresu.');

    const types = Array.isArray(stats.wedlug_typu) ? stats.wedlug_typu : [];
    renderRows(document.getElementById('admin-types-tbody'), types, [
      { label: 'Tryb', render: row => primarySecondary(row.typ_nazwa || row.typ) },
      { label: 'Losowania', render: row => primarySecondary(`${integer(row.liczba_losowan)}`, `${integer(row.liczba_porazek)} porażek`) },
      { label: 'Koszt', render: row => primarySecondary(`${money(row.suma_kosztow)} monet`) },
      { label: 'Wypłaty', render: row => primarySecondary(`${money(row.suma_wyplat)} monet`, `Bilans graczy: ${money(row.bilans)}`) },
      { label: 'RTP', render: row => primarySecondary(rtp(row.rtp)) },
    ], 'Brak losowań w wybranym oknie.');

    const rarities = Array.isArray(stats.rozbicie_rzadkosci) ? stats.rozbicie_rzadkosci : [];
    renderRows(document.getElementById('admin-rarities-tbody'), rarities, [
      { label: 'Rzadkość', render: row => primarySecondary(row.nazwa, row.kod) },
      { label: 'Liczba', render: row => primarySecondary(integer(row.liczba)) },
    ], 'Brak udanych losowań w wybranym oknie.');

    const wins = Array.isArray(stats.najwieksze_wygrane) ? stats.najwieksze_wygrane : [];
    renderRows(document.getElementById('admin-wins-tbody'), wins, [
      { label: 'Data i gracz', render: row => primarySecondary(row.czas, row.login) },
      { label: 'Przedmiot', render: row => primarySecondary(row.nazwa, row.typ) },
      { label: 'Rzadkość', render: row => primarySecondary(row.rzadkosc) },
      { label: 'Wartość', render: row => primarySecondary(`${money(row.wygrana_wartosc)} monet`) },
    ], 'Brak udanych losowań w wybranym oknie.');

    const audit = Array.isArray(data.dziennik_audytowy) ? data.dziennik_audytowy : [];
    document.getElementById('admin-audit-scope').textContent = `Wyświetlono ${audit.length} najnowszych wpisów; żądany limit: ${auditLimit}.`;
    renderRows(document.getElementById('admin-audit-tbody'), audit, [
      { label: 'Czas', render: row => primarySecondary(row.czas, `Wpis ${row.id}`) },
      { label: 'Administrator', render: row => primarySecondary(row.login || 'System', row.user_id ? `ID ${row.user_id}` : null) },
      { label: 'Akcja', render: row => badge(row.akcja) },
      { label: 'Szczegóły', render: row => element('span', 'admin-alert-details', row.szczegoly || '—') },
    ], 'Dziennik audytowy jest pusty.');
  }

  async downloadReport(format, button) {
    if (!this.isAdmin || !['csv', 'json'].includes(format)) return;
    const generation = this.generation;
    button.disabled = true;
    this.setStatus('monitoring', `Przygotowywanie raportu ${format.toUpperCase()}…`);
    try {
      const result = await this.app.api.download(`admin/raport.php?format=${format}`);
      if (!this.isAdmin || generation !== this.generation) return;
      const extension = format.toLowerCase();
      const filename = result.filename || `raport-mocnydrop-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
      const url = URL.createObjectURL(result.blob);
      const link = element('a');
      link.href = url;
      link.download = filename;
      link.hidden = true;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.setStatus('monitoring', `Pobrano plik ${filename}.`, 'success');
    } catch (error) {
      if (this.isAdmin && generation === this.generation) this.setStatus('monitoring', error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = window.mocnyDropApp;
  if (!app) return;
  app.adminPanel = new AdminPanel(app);
  app.adminPanel.init();
});
