export const API_BASE = 'api/';
export const ACCESS_KEY = 'mocnydrop_access_token';
export const REFRESH_KEY = 'mocnydrop_refresh_token';

export const PHASES = Object.freeze({
  IDLE: 'idle',
  REQUESTING: 'requesting',
  SPINNING: 'spinning',
  REVEAL: 'reveal',
  ERROR: 'error',
});

export const PHASE_ORDER = Object.freeze([
  PHASES.IDLE,
  PHASES.REQUESTING,
  PHASES.SPINNING,
  PHASES.REVEAL,
]);

// Milisekundy od początku rzutu. Branie wymaga też odpowiedzi serwera.
export const TIMINGS = Object.freeze({
  backswing: 300,
  landing: 950,
  requesting: 1550,
  spinMin: 1800,
  spinMax: 2100,
  reducedScale: 0.2,
});

export const STATUS_TEXT = Object.freeze({
  [PHASES.IDLE]: '',
  [PHASES.REQUESTING]: 'Zarzucanie…',
  [PHASES.SPINNING]: 'Branie!',
  [PHASES.REVEAL]: '',
  [PHASES.ERROR]: '',
});

export const BUTTON_TEXT = Object.freeze({
  idle: 'Zarzuć wędkę',
  requesting: 'Zarzucanie…',
  spinning: 'Holowanie…',
  reveal: 'Złowiono!',
  error: 'Zarzuć wędkę',
});

export function castsLabel(count) {
  const n = Math.abs(Number(count) || 0);
  const last = n % 10;
  const lastTwo = n % 100;
  if (n === 1) return '1 zarzut';
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${n} zarzuty`;
  return `${n} zarzutów`;
}

export const RARITY_ORDER = Object.freeze([
  'pospolita', 'przecietna', 'niezla', 'mityczna', 'niesamowita', 'ultra',
]);
