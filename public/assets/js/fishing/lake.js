export function drawWeather(ctx, width, spot, time) {
  const rain = spot.key === 'glebinowa';
  const river = spot.key === 'spinningowa';
  const abyss = spot.key === 'otchlani';
  ctx.clearRect(0, 0, width, 400);
  ctx.save();
  ctx.fillStyle = abyss ? '#54faff' : '#fff3ce';
  for (let i = 1; i < 80; i++) {
    const x = (i * 197 + time * (river ? 138 : 10)) % width;
    const y = 185 + (i * 47) % 212;
    ctx.globalAlpha = 0.19 + 0.18 * Math.sin(i * 42 + time * 3);
    ctx.fillRect(x, y, (river ? 54 : 12) + i % 23, 1.4);
    if (rain) {
      const top = (time * 410 + 83 * i) % 410;
      ctx.strokeStyle = '#b2d8ff';
      ctx.beginPath();
      ctx.moveTo(x - top / 4 + 40, top);
      ctx.lineTo(x - top / 4 + 37, top + 12);
      ctx.stroke();
    } else if (abyss || (i % 4 === 0 && (spot.key === 'bambusowa' || spot.key === 'splawikowa'))) {
      ctx.globalAlpha *= 2.4;
      ctx.beginPath();
      ctx.arc(x, y - 40 + Math.sin(i + time) * 9, abyss ? 2 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Motyw wynika z ikony, więc sortowanie i identyfikatory wędki nie zmieniają łowiska.
const waters = {
  bambusowa: ['Staw o świcie', '#f4c27a', ['#638fa2', '#f7be91', '#fff1b1'], ['#ffc78d', '#548980', '#164143', '#0b292a']],
  splawikowa: ['Jezioro o zmierzchu', '#48dbac', ['#101d45', '#394f83', '#a784a2', '#ffbc8f'], ['#997f97', '#6a7899', '#245274', '#143651', '#091c30']],
  spinningowa: ['Górski potok', '#79d8fa', ['#23649d', '#89cfe1', '#fff6db'], ['#b2d8de', '#21889b', '#13475d', '#092438']],
  morska: ['Zatoka latarni', '#f99b59', ['#63508d', '#e67977', '#ffcf7e'], ['#ef8e6e', '#595184', '#263458', '#0f1a37']],
  glebinowa: ['Morze burz', '#a1a7ff', ['#0c1829', '#354c68', '#96b3c4'], ['#547496', '#1d4361', '#101f39', '#070f1c']],
  otchlani: ['Otchłań', '#3aecff', ['#10092b', '#451279', '#b753b4'], ['#702386', '#36217c', '#0d3156', '#080f21']],
};

export function fishingSpot(icon = '') {
  const type = icon?.match(/rod_([a-z]+)\.svg$/)?.[1];
  const key = Object.hasOwn(waters, type) ? type : 'splawikowa';
  const [name, accent, sky, water] = waters[key];
  return { key, name, accent, sky, water };
}

export function drawLake(ctx, width, spot) {
  const dawn = spot.key === 'bambusowa';
  const alpine = spot.key === 'spinningowa';
  const storm = spot.key === 'glebinowa';
  const abyss = spot.key === 'otchlani';
  const coast = spot.key === 'morska' || storm;
  const cabin = spot.key === 'splawikowa';
  const shore = 178;
  const moon = width * 0.72;
  let seed = 41;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  function gradient(y, end, colors) {
    const fill = ctx.createLinearGradient(0, y, 0, end);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    ctx.fillStyle = fill;
    ctx.fillRect(0, y, width, end - y);
  }

  function pine(x, y, height) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x, y - height);
      for (let i = 1; i <= 8; i++) {
        const branch = side * height * (0.03 + i * 0.014) * (0.7 + random() * 0.6);
        const top = y - height * (1 - i / 8);
        ctx.lineTo(x + branch, top);
        ctx.lineTo(x + branch * 0.42, top - height * 0.038);
      }
      ctx.lineTo(x - side, y);
      ctx.fill();
    }
  }

  function shape(color, ...points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.fill();
  }

  gradient(0, shore, spot.sky);
  if (cabin || abyss) {
    for (let i = 0; i < width / 6; i++) {
      ctx.fillStyle = `rgba(255,244,218,${random() * 0.8})`;
      const size = 0.6 + random() * 1.4;
      ctx.fillRect(random() * width, random() * 100, size, size);
    }
  }
  if (abyss) {
    for (let x = 0; x < width; x += 2) {
      const y = 52 + Math.sin(x / 88) * 29 + Math.cos(x / 32) * 7;
      const light = ctx.createLinearGradient(0, y - 80, 0, y);
      light.addColorStop(0, '#4affff00');
      light.addColorStop(1, '#4affff6b');
      ctx.fillStyle = light;
      ctx.fillRect(x, y - 80, 2, 80 + random() * 4);
    }
  }
  const altitude = dawn || coast ? 113 : 76;
  ctx.save();
  ctx.translate(0, altitude - 76);
  const halo = ctx.createRadialGradient(moon, 76, 20, moon, 76, 118);
  halo.addColorStop(0, abyss ? '#22eaff99' : '#ffdeaa66');
  halo.addColorStop(1, '#ffc4a000');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 76 - altitude, width, shore);
  ctx.fillStyle = abyss ? '#8dfbff' : '#fff2ce';
  ctx.beginPath();
  ctx.arc(moon, 76, dawn || coast || abyss ? 36 : 24, 0, Math.PI * 2);
  ctx.fill();
  if (abyss) {
    ctx.fillStyle = '#291249';
    ctx.beginPath();
    ctx.arc(moon - 5, 71, 33, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  for (let i = 0; i < (storm ? 145 : 32); i++) {
    const x = random() * width;
    const y = storm ? random() * 143 : 80 + random() * 64;
    ctx.fillStyle = storm ? '#26354aad' : '#ffcbaf3b';
    ctx.beginPath();
    ctx.ellipse(x, y, 12 + random() * 80, 0.6 + random() * (storm ? 17 : 2), -0.02, 0, 2 * Math.PI);
    ctx.fill();
  }

  if (alpine) {
    for (const [u, top] of [[0.38, 70], [0.83, 61], [0.55, 22], [0.69, 74]]) {
      const x = width * u;
      const base = (shore - top) * 1.36;
      shape('#507697', [x - base, shore], [x, top], [x + base, shore]);
      shape('#345571', [x, top], [x + base, shore], [x - 14, shore], [x + 9, top + 39]);
      shape('#effbfc', [x - 64, top + 47], [x, top], [x + 54, top + 40],
        [x + 18, top + 24], [x + 14, top + 40], [x, top + 15], [x - 28, top + 57], [x - 26, top + 30]);
    }
  }
  const ridges = coast ? [] : dawn ? ['#d8a880', '#ab9672', '#53796c', '#214747']
    : abyss ? ['#62358a', '#49257b', '#2c1f60', '#16153c'] : ['#695d83', '#3e4a70', '#203854', '#102639'];
  ridges.forEach((color, layer) => {
    ctx.fillStyle = color;
    let noise = 0;
    for (let x = 0; x < width; x += 2) {
      const u = x / width;
      noise = noise * 0.94 + random() * 4 - 2;
      const y = Math.min(shore, (alpine || dawn ? 158 : 134) + layer * 17 - 106 * Math.abs(u - 0.62)
        + 13 * Math.sin(u * 15 + layer * 4) + 6 * Math.sin(u * 36 + layer) + noise);
      ctx.fillRect(x, y, 2.5, shore - y);
      if (abyss && layer === 3 && random() < 0.1) {
        const h = random() * 95;
        shape(color, [x - 17, shore], [x, y - h], [x + 9, shore]);
      } else if (layer >= 2 && y < shore - 2) pine(x, y + 3, 5 + random() * (layer === 3 ? 36 : 14));
    }
  });

  const house = width * 0.83;
  if (cabin || dawn) {
    ctx.fillStyle = '#0a1a2c';
    ctx.fillRect(house - 20, shore - 20, 40, 20);
    ctx.beginPath();
    ctx.moveTo(house - 27, shore - 18);
    ctx.lineTo(house - 7, shore - 34);
    ctx.lineTo(house + 12, shore - 34);
    ctx.lineTo(house + 27, shore - 18);
    ctx.fill();
    ctx.fillRect(house + 8, shore - 39, 5, 12);
    ctx.fillRect(house - 63, shore - 5, 66, 3);
    for (let x = -60; x < -20; x += 14) ctx.fillRect(house + x, shore - 8, 2, 8);
    ctx.fillStyle = '#ffce80';
    for (const x of [-14, -9, 6, 11]) ctx.fillRect(house + x, shore - 15, 4, 7);
  } else if (coast) {
    const x = house;
    if (storm) {
      shape('#0b1c2a', [x - 78, 159], [x + 54, 153], [x + 34, shore], [x - 61, shore]);
      ctx.fillRect(x - 46, 133, 38, 29);
      ctx.fillRect(x - 37, 114, 7, 24);
      ctx.fillRect(x + 24, 97, 3, 60);
      shape('#203042', [x + 21, 100], [x + 16, 145], [x - 22, 145]);
      ctx.fillStyle = '#ffe5a1';
      for (let i = 0; i < 4; i++) ctx.fillRect(x - 42 + i * 8, 138, 5, 6);
    } else {
      shape('#312748', [x - 80, shore], [x - 16, 155], [x + 9, 149], [x + 72, shore]);
      shape('#ffe8cc', [x - 15, 157], [x - 8, 86], [x + 8, 86], [x + 14, 157]);
      for (const y of [100, 130]) shape('#b84745', [x - 10, y], [x + 10, y], [x + 11, y + 15], [x - 11, y + 15]);
      ctx.fillStyle = '#332647';
      ctx.fillRect(x - 14, 82, 28, 5);
      ctx.fillRect(x - 9, 66, 18, 19);
      shape('#342743', [x - 13, 66], [x, 55], [x + 13, 66]);
      ctx.fillStyle = '#fff6ad';
      ctx.fillRect(x - 6, 69, 12, 11);
      shape('#ffed9f45', [x - 6, 70], [x - 6, 79], [x - 202, 112], [x - 202, 83]);
    }
    for (let i = 0; i < 6; i++) {
      const bx = width * 0.45 + random() * width * 0.22;
      const by = 55 + random() * 54;
      shape('#212343', [bx - 13, by - 4], [bx, by], [bx + 10, by - 7], [bx, by + 3]);
    }
  }

  gradient(shore, 400, spot.water);
  // Odbicia brzegu rozbite na nieregularne pasma.
  const scale = ctx.canvas.height / 400;
  for (let d = 0; d < shore; d += 2) {
    ctx.globalAlpha = 0.83 * (1 - d / shore);
    const shift = (random() - 0.5) * (4 + d * 0.6);
    ctx.drawImage(ctx.canvas, 0, (shore - d - 2) * scale, ctx.canvas.width, 2 * scale,
      shift, shore + d, width, 3.2);
  }
  for (let i = 0; i < width; i++) {
    const d = random() ** 2 * 222;
    ctx.globalAlpha = random() * 0.3;
    ctx.fillStyle = i % 2 ? '#061e35' : '#cbe9ff';
    ctx.fillRect(random() * width, shore + d, 4 + random() * 44, 0.5 + d / 150);
  }
  for (let i = 0; i < 155; i++) {
    const d = random() ** 2 * 180;
    const windowLight = i % 4 === 0 && !alpine && !abyss;
    const x = (windowLight ? house : moon) + (random() - 0.5) * (25 + d * 0.56);
    ctx.fillStyle = abyss ? '#48f6ff' : storm ? '#93a7c7' : windowLight ? '#ffb058' : '#ffe3bd';
    ctx.globalAlpha = random() * 0.88 * (1 - d / 180);
    ctx.fillRect(x - 10, shore + d * (windowLight ? 0.36 : 1), 3 + random() * 31, 1 + d / 125);
  }
  ctx.globalAlpha = 1;
  for (const edge of [0, width]) {
    const side = edge ? -1 : 1;
    if (coast || abyss) {
      for (let i = 0; i < 14; i++) {
        const x = edge + side * random() * width * 0.15;
        const y = 410 - random() * (abyss ? 188 : 70);
        const color = abyss ? '#100b2e' : '#141c32';
        shape(color, [x - 74, 410], [x - 12, y + 11], [x + 12, y], [x + 48, 410]);
        shape(abyss ? '#4f4096' : '#35405d', [x - 12, y + 11], [x + 12, y], [x - 20, y + 43]);
      }
      continue;
    }
    ctx.fillStyle = dawn ? '#102f2f' : '#071a2a';
    ctx.beginPath();
    ctx.moveTo(edge, 175);
    ctx.lineTo(edge + side * width * 0.14, 201);
    ctx.lineTo(edge, 238);
    ctx.fill();
    for (let i = 0; i < 48; i++) {
      const x = random() * width * 0.14;
      const y = 218 - 17 * x / (width * 0.14);
      const h = (1 - x / (width * 0.15)) * (70 + random() * 163);
      pine(edge + x * side, y, h);
    }
    for (let i = 0; i < 86; i++) {
      const x = edge + side * random() * width * 0.16;
      const tip = 400 - random() * (130 - Math.abs(x - edge) * 0.5);
      ctx.beginPath();
      ctx.moveTo(x, 400);
      ctx.quadraticCurveTo(x, tip + 25, x + random() * 55 - 22, tip);
      ctx.lineTo(x + 6, 400);
      ctx.fill();
    }
  }
  if (dawn) {
    for (let i = 0; i < 22; i++) {
      const x = width * (0.73 + random() * 0.24);
      const y = 289 + random() * 101;
      ctx.fillStyle = i % 2 ? '#307263' : '#559165';
      ctx.beginPath();
      ctx.ellipse(x, y, 14 + random() * 21, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      if (i % 5 === 0) shape('#ffcacb', [x - 10, y - 10], [x, y - 5], [x + 9, y - 13], [x + 4, y], [x - 5, y]);
    }
  }
}
