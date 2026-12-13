import { buildStrip, stripTargetIndex } from './contract.js';

const REEL_TRAVEL = 14;
const REEL_MARGIN = 6;

/** Ikona tylko ze znanego katalogu — payload z serwera nie wstrzyknie URL-a. */
export function safeIcon(item) {
  const raw = String((item && item.ikona) || '');
  return /^assets\/icons\/[\w.-]+\.(png|svg)$/.test(raw) ? raw : '';
}

export function moveStrip(element, haul) {
  const remaining = (1 - Math.max(0, Math.min(1, haul / 0.78))) ** 3;
  const offset = -REEL_MARGIN - 0.5 - REEL_TRAVEL * (1 - remaining);
  element.style.setProperty('--offset', offset);
  return Math.floor(-offset);
}

export function renderStrip(element, payload, fish) {
  const { reel, reel_indeks_wygranej: index } = payload;
  const strip = buildStrip(reel);
  const target = stripTargetIndex(reel.length, index);
  const cells = [];
  let winnerIcon = null;
  // Tylko widoczny wycinek i droga do środka. Środek używa ikony z karty.
  for (let offset = -REEL_TRAVEL - REEL_MARGIN; offset <= REEL_MARGIN; offset++) {
    const item = offset === 0 ? fish : strip.at((target + offset) % strip.length);
    const cell = document.createElement('span');
    const icon = safeIcon(item);
    if (icon) {
      const image = new Image();
      image.src = icon;
      image.alt = item.nazwa;
      cell.append(image);
      if (offset === 0) winnerIcon = image;
    } else {
      cell.textContent = item.nazwa;
    }
    cells.push(cell);
  }
  element.replaceChildren(...cells);
  return winnerIcon;
}
