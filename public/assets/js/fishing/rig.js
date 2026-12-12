import { TIMINGS } from './config.js';

const clamp = t => Math.max(0, Math.min(1, t));
function ease(t) {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
}

// Rzut i hol mają osobne zegary. Przy wolnej odpowiedzi spławik czeka na wodzie.
export function rigPose(width, elapsed, haul) {
  const wind = ease(elapsed / TIMINGS.backswing);
  const flight = clamp((elapsed - TIMINGS.backswing) / (TIMINGS.landing - TIMINGS.backswing));
  const swing = ease(flight * 2.6);
  const rest = ease((flight - 0.4) / 0.6);
  const drift = Math.max(0, elapsed - TIMINGS.landing);
  const bite = ease(haul / 0.1) - ease((haul - 0.1) / 0.16);
  const pull = ease((haul - 0.1) / 0.64);
  const lift = ease((haul - 0.64) / 0.26);
  const tension = ease((haul - 0.07) / 0.12) - ease((haul - 0.64) / 0.23);
  const tug = tension * Math.sin(haul * 29);
  const tipX = width * (0.405 - 0.175 * wind + 0.25 * swing - 0.03 * rest
    - 0.035 * tension - 0.06 * lift + 0.009 * tug);
  const tipY = 116 - 69 * wind + 166 * swing - 43 * rest - 39 * tension - 93 * lift + 7 * tug;
  const bend = 23 + 35 * Math.sin(Math.PI * swing) + 52 * tension + 9 * tug;

  if (elapsed < TIMINGS.backswing) {
    return { tipX, tipY, bend, x: tipX + width * 0.05 * Math.sin(Math.PI * wind), y: tipY + 92, slack: 6 };
  }
  const x = width * (0.23 + 0.41 * flight - 0.19 * pull - 0.06 * lift + 0.012 * tug);
  const water = 264 + pull * 18;
  const bob = 3 * Math.sin(drift / 155) + 14 * Math.exp(-drift / 130) * Math.sin(drift / 40);
  const y = 139 + 125 * flight - 493 * flight * (1 - flight) + pull * 18
    + (bob + 24 * bite + 4 * tug) * (1 - lift) - 133 * lift;
  const tilt = 1.15 * Math.sin(Math.PI * flight) - 0.45 * tension;
  return { tipX, tipY, bend, x, y, water, lift, tilt, slack: (6 + 20 * flight) * (1 - tension) * (1 - lift) };
}

function drawRod(ctx, width, { tipX, tipY, bend, x, y, slack }, haul, accent) {
  const base = width * 0.09;
  const dx = tipX - base;
  const dy = tipY - 410;
  const length = Math.hypot(dx, dy);
  ctx.save();
  ctx.translate(base, 410);
  ctx.rotate(Math.atan2(dy, dx));
  // Zwężający się blank i przelotki na tej samej krzywej co szczytówka.
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.quadraticCurveTo(length / 2, -bend - 4, length, -1.5);
  ctx.lineTo(length, 1.5);
  ctx.quadraticCurveTo(length / 2, -bend + 4, 0, 6);
  ctx.fillStyle = '#09111d';
  ctx.fill();
  ctx.strokeStyle = '#b7d7e6';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  for (const t of [0.23, 0.47, 0.68, 0.85, 0.98]) {
    const h = -2 * bend * t * (1 - t);
    ctx.fillStyle = accent;
    ctx.fillRect(t * length - 2, h - 5 + t * 4, 5, 11 - t * 8);
    ctx.beginPath();
    ctx.arc(t * length, h + 8 - t * 5, 4 - t * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.rotate(Math.atan2(-2 * bend, length));
  ctx.fillStyle = '#8a5133';
  ctx.fillRect(0, -10, 65, 20);
  ctx.fillStyle = '#d8965a';
  ctx.fillRect(0, -9, 65, 6);
  ctx.fillStyle = '#101b2a';
  for (const i of [25, 30, 60]) ctx.fillRect(i, -11, 4, 22);
  for (const r of [20, 14, 5]) {
    ctx.beginPath();
    ctx.arc(56, 20, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = r === 14 ? accent : '#89aabb';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.translate(56, 20);
  ctx.rotate(8 * Math.PI * ease((haul - 0.1) / 0.64));
  ctx.fillStyle = '#d7e5ea';
  ctx.fillRect(0, -1.5, 15, 3);
  ctx.fillRect(13, -4, 5, 8);
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.quadraticCurveTo((tipX + x) / 2 - slack, (tipY + y) / 2 + slack, x, y);
  ctx.strokeStyle = '#fff9e6db';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function splash(ctx, x, y, age) {
  if (age < 0 || age > 1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 1 - age;
  ctx.fillStyle = ctx.strokeStyle = '#d6f6ff';
  ctx.beginPath();
  ctx.ellipse(0, 0, 8 + 90 * age, 2 + 14 * age, 0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = -6; i <= 6; i++) {
    const h = age * (150 * age - 80 - 63 * Math.sin(i * 7));
    if (h < 0) ctx.fillRect(i * 18 * age, h, 3, 5);
  }
  ctx.restore();
}

export function drawRig(ctx, width, accent, elapsed = 0, haul = 0, icon = null) {
  ctx.clearRect(0, 0, width, 400);
  const pose = rigPose(width, elapsed, haul);
  const { x, y, water, lift } = pose;
  const drift = elapsed - TIMINGS.landing;
  drawRod(ctx, width, pose, haul, accent);
  if (drift >= 0) {
    splash(ctx, width * 0.64, 264, drift / 830);
    splash(ctx, width * 0.45, 282, (haul - 0.66) / 0.34);
    const wake = 1 - ease(lift);
    ctx.strokeStyle = '#d3f3ffb0';
    ctx.beginPath();
    ctx.ellipse(x, water, (21 + 5 * Math.sin(drift / 165)) * wake, 4 * wake, 0, 0, 2 * Math.PI);
    if (haul > 0.12 && haul < 0.74) {
      const trail = Math.sin(Math.PI * (haul - 0.12) / 0.62);
      ctx.moveTo(x + 76 * trail, water - 17 * trail);
      ctx.quadraticCurveTo(x - 30 * trail, water, x + 61 * trail, water + 6 * trail);
    }
    ctx.stroke();
  }
  ctx.save();
  if (drift >= 0) {
    ctx.beginPath();
    ctx.rect(0, 0, width, water + 3);
    ctx.clip();
  }
  ctx.translate(x, y);
  ctx.rotate(pose.tilt || 0);
  ctx.fillStyle = '#fff4d4';
  ctx.fillRect(-2, -27, 4, 39);
  ctx.beginPath();
  ctx.ellipse(0, -5, 9, 13, 0, 0, 2 * Math.PI);
  ctx.fill();
  ctx.strokeStyle = '#242337';
  ctx.stroke();
  ctx.fillStyle = '#ff5235';
  ctx.fillRect(-2, -28, 4, 9);
  ctx.beginPath();
  ctx.ellipse(0, -5, 9, 13, 0, Math.PI, 2 * Math.PI);
  ctx.fill();
  if (drift < 0 || lift > 0) {
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(0, 39);
    ctx.arc(-5, 39, 5, 0, Math.PI);
    ctx.strokeStyle = '#e2effc';
    ctx.stroke();
    if (lift > 0 && icon?.naturalWidth) {
      ctx.translate(-5, 42);
      ctx.rotate(1.2 + 0.24 * Math.sin(haul * 37));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(icon, -15, -36, 72, 72);
    }
  }
  ctx.restore();
}
