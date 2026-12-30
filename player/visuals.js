// One function per visual. Each gets (c, s): the 2D context and the scene state
//   s.t    seconds since the scene began     s.p    progress 0..1
//   s.T    seconds since the video began     s.dur  scene length
//   s.params, s.pal (gold/hot/cool), s.cue(name, fallback), s.gl(shader, a, b)
import {
  W, H, TAU, clamp, lerp, ramp, smooth, outCubic, outExpo, outBack, rand, alpha, canvas, label,
  astronaut, drawAstronaut, speedLines,
} from './kit.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');

function blackhole(c, s) {
  const { from = 24, to = 12, tilt = 0.15, roll = 0.3, disk = 1, sky = 1, source = 0 } = s.params;
  const dist = from * (to / from) ** smooth(s.p);
  s.gl('blackhole', [dist, tilt + 0.05 * Math.sin(s.t * 0.5), roll + s.t * 0.03, disk], [sky, 0.4 + s.t * 0.09, source * smooth(ramp(s.t, 0.2, s.cue('ring', 1.5)))]);
  if (s.params.astronaut) {
    // Tumbles from the foreground into the hole.
    const k = s.p ** 0.8, turn = k * 3.1;
    drawAstronaut(c, W / 2 + Math.cos(turn) * 330 * (1 - k), lerp(1090, H / 2, k * k) - Math.sin(turn) * 170 * (1 - k),
      lerp(0.62, 0.05, k), -0.5 + s.t * 0.9, astronaut(s.t));
  }
}

function well(c, s) {
  const { count = 100, label: name = '', from = 0 } = s.params;
  c.fillStyle = '#03040b'; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 170; i++) {
    c.fillStyle = `rgba(255,255,255,${0.15 + 0.6 * rand(i, 4) * (0.6 + 0.4 * Math.sin(s.t * 3 + i))})`;
    c.fillRect(rand(i) * W, rand(i, 2) * H, 2 + 2 * rand(i, 3), 2 + 2 * rand(i, 3));
  }
  const at = s.cue('count', 0.3), grow = smooth(ramp(s.t, at - 0.3, at + 1.8)), spin = s.t * 0.28, tilt = 0.5 + 0.1 * s.p;
  const project = (r, ang) => {
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r, y = -(150 + 1050 * grow) / (1 + (r / 95) ** 1.25);
    const zz = z * Math.cos(tilt) - y * Math.sin(tilt), yy = y * Math.cos(tilt) + z * Math.sin(tilt), k = 1500 / (1850 + zz);
    return [W / 2 + x * k, 830 - yy * k * 0.95, k, r];
  };
  c.save(); c.globalCompositeOperation = 'lighter';
  const line = (pts, a) => {
    for (let i = 1; i < pts.length; i++) {
      const near = clamp(1 - pts[i][3] / 950);
      c.strokeStyle = near > 0.55 ? alpha(s.pal.hot, a * (0.3 + near)) : alpha(s.pal.cool, a * (0.12 + near));
      c.lineWidth = 1.5 + 2.2 * near;
      c.beginPath(); c.moveTo(pts[i - 1][0], pts[i - 1][1]); c.lineTo(pts[i][0], pts[i][1]); c.stroke();
    }
  };
  for (let j = 0; j < 22; j++) {
    const r = 1000 * (((j + s.t * -0.7) % 22 + 22) % 22 / 22) ** 1.5 + 24;
    line(Array.from({ length: 65 }, (_, i) => project(r, (i / 64) * TAU + spin)), 0.8);
  }
  for (let j = 0; j < 32; j++) line(Array.from({ length: 24 }, (_, i) => project(24 + 1000 * (i / 23) ** 1.7, (j / 32) * TAU + spin)), 0.55);
  // Little suns spiral in.
  for (let i = 0; i < 90; i++) {
    const life = (s.t * (0.2 + 0.2 * rand(i, 1)) + rand(i, 2)) % 1, r = 24 + 900 * (1 - life) ** 1.4;
    const [x, y, k] = project(r, rand(i, 3) * TAU + life * 7), size = (13 + 18 * rand(i, 5)) * k * Math.sin(Math.PI * Math.min(1, life * 1.15)) ** 0.5;
    if (!(size > 0)) continue;
    const g = c.createRadialGradient(x, y, 0, x, y, size * 2.4);
    g.addColorStop(0, '#fff'); g.addColorStop(0.25, s.pal.gold); g.addColorStop(1, alpha(s.pal.hot, 0));
    c.fillStyle = g; c.fillRect(x - size * 2.4, y - size * 2.4, size * 4.8, size * 4.8);
  }
  c.restore();
  const k = outExpo(ramp(s.t, at, at + 1.7)), pop = outBack(ramp(s.t, at - 0.1, at + 0.35));
  if (pop > 0) {
    c.save(); c.translate(W / 2, 445); c.scale(pop, pop);
    label(c, fmt(lerp(from, count, k)), 0, 0, 200, { color: s.pal.gold, shiny: true, stroke: 18 });
    label(c, name, 0, 165, 100, { stroke: 14 });
    c.restore();
  }
}

function clocks(c, s) {
  const slow = s.cue('slow', s.dur * 0.3), red = s.cue('red', s.dur * 0.5), freeze = s.cue('freeze', s.dur * 0.8);
  s.gl('blackhole', [15, 0.1, -0.5, 0.75], [0.6, s.t * 0.05]);
  c.fillStyle = 'rgba(3,4,12,.62)'; c.fillRect(0, 0, W, H);
  const chill = ramp(s.t, slow, freeze);
  // Integral of a rate that eases from 1 to 0, so the hand never jumps.
  const span = freeze - slow, u = clamp((s.t - slow) / span);
  const mine = Math.min(s.t, slow) + span * (u - u * u + (u * u * u) / 3);
  const face = (y, time, name, col, dim) => {
    const r = 185, x = 320, pop = outBack(ramp(s.t, 0, 0.45));
    c.save(); c.translate(x, y); c.scale(pop, pop); c.globalAlpha = dim;
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = '#080b1ae0'; c.fill();
    c.shadowColor = col; c.shadowBlur = 45; c.lineWidth = 14; c.strokeStyle = col; c.stroke(); c.shadowBlur = 0;
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0, q = (i / 60) * TAU;
      c.lineWidth = big ? 9 : 3; c.strokeStyle = big ? '#fff' : '#ffffff66';
      c.beginPath(); c.moveTo(Math.sin(q) * (r - 24), -Math.cos(q) * (r - 24));
      c.lineTo(Math.sin(q) * (r - (big ? 58 : 40)), -Math.cos(q) * (r - (big ? 58 : 40))); c.stroke();
    }
    const hand = (turns, len, w, color) => {
      c.save(); c.rotate(turns * TAU); c.lineCap = 'round'; c.lineWidth = w; c.strokeStyle = color;
      c.beginPath(); c.moveTo(0, 26); c.lineTo(0, -len); c.stroke(); c.restore();
    };
    for (let g = 5; g > 0; g--) { c.globalAlpha = dim * 0.09 * (6 - g); hand((time - g * 0.035) * 0.55, 132, 11, col); }
    c.globalAlpha = dim;
    hand(time * 0.55 / 12 + 0.85, 86, 16, '#fff'); hand(time * 0.55, 134, 10, col);
    c.beginPath(); c.arc(0, 0, 19, 0, TAU); c.fillStyle = col; c.fill();
    c.restore();
    label(c, name, 320, y - 238, 62, { max: 520, stroke: 10 });
  };
  const col = chill > 0 ? `rgb(${lerp(90, 255, chill)},${lerp(169, 48, chill)},${lerp(255, 32, chill)})` : s.pal.cool;
  face(590, s.t, s.params.a ?? 'A', s.pal.gold, 1);
  face(1060, mine, s.params.b ?? 'B', col, lerp(1, 0.6, ramp(s.t, freeze, s.dur)));
  // The traveller reddens, dims and stops moving.
  const img = canvas(480, 760), k = img.getContext('2d');
  k.drawImage(astronaut(mine), 0, 0);
  k.globalCompositeOperation = 'source-atop';
  k.fillStyle = `rgba(255,20,0,${0.72 * smooth(ramp(s.t, red - 0.5, red + 0.5))})`; k.fillRect(0, 0, 480, 760);
  c.save(); c.globalAlpha = lerp(1, 0.35, ramp(s.t, red, s.dur));
  drawAstronaut(c, 790 + 14 * Math.sin(mine * 2.2), 830 + 34 * Math.sin(mine * 1.7), 0.8 * outBack(ramp(s.t, 0.1, 0.6), 1.2), 0.22 * Math.sin(mine * 1.3), img);
  c.restore();
}

function tunnel(c, s) {
  const { speed = 1, twist = 1.1, core = 0.1 } = s.params;
  s.gl('tunnel', [s.t * 1.7 * speed, twist, 0, 0.04], [1, core + 0.025 * Math.sin(s.t * 2)]);
  const cy = H / 2 - 0.04 * W;
  speedLines(c, s.t, W / 2, cy, s.pal.gold, 44, 0.8 * speed);
  if (s.params.arrows) {
    // Every arrow, from every side, points at the centre.
    for (let i = 0; i < 24; i++) {
      const ring = i % 3, q = (Math.floor(i / 3) / 8) * TAU + ring * 0.26 + s.t * 0.12, k = 1 - ((s.t * 0.42 + ring / 3) % 1);
      const r = 130 + 760 * k ** 1.5, z = 0.25 + 1.15 * k;
      c.save(); c.translate(W / 2 + Math.cos(q) * r, cy + Math.sin(q) * r); c.rotate(q + Math.PI); c.scale(z, z);
      c.globalAlpha = Math.sin(k * Math.PI) ** 0.6 * 0.95; c.lineWidth = 17; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = s.pal.gold;
      c.beginPath(); c.moveTo(-24, -38); c.lineTo(20, 0); c.lineTo(-24, 38); c.stroke(); c.restore();
    }
  }
  if (s.params.astronaut) drawAstronaut(c, W / 2 + Math.sin(s.t * 1.3) * 60 * (1 - s.p), cy + 40 * (1 - s.p), lerp(0.85, 0.16, smooth(s.p)), s.t * 0.75, astronaut(s.t));
}

function counter(c, s) {
  const { from = 0, to = 100, label: name = '', suffix = '', background = 'tunnel' } = s.params;
  if (background === 'tunnel') s.gl('tunnel', [s.t * 2.4, -1.6, 0, 0.12], [0.75, 0.36]);
  else s.gl('planet', [0.3, s.t * 0.2, 0.5, 1], [0.8, 0.12]);
  const at = s.cue('count', 0.4), k = smooth(ramp(s.t, 0.1, at + 0.35)), y = 770;
  const beat = Math.exp(-((s.t * 2) % 1) * 5);
  c.save(); c.translate(W / 2, y); c.lineCap = 'round';
  c.beginPath(); c.arc(0, 0, 360, 0, TAU); c.fillStyle = '#04050fcc'; c.fill();
  for (let i = 0; i < 72; i++) {
    const on = i / 72 < k; c.save(); c.rotate((i / 72) * TAU);
    c.strokeStyle = on ? s.pal.gold : '#ffffff2c'; c.lineWidth = 9;
    c.beginPath(); c.moveTo(0, -372); c.lineTo(0, -412 - (on ? 20 * beat : 0)); c.stroke(); c.restore();
  }
  c.shadowColor = s.pal.hot; c.shadowBlur = 40; c.strokeStyle = s.pal.hot; c.lineWidth = 12;
  c.beginPath(); c.arc(0, 0, 344, -TAU / 4, -TAU / 4 + TAU * k + 0.001); c.stroke();
  c.restore();
  const punch = 1 + 0.18 * Math.exp(-Math.max(0, s.t - at - 0.3) * 7) * (s.t > at + 0.3) + 0.03 * beat;
  c.save(); c.translate(W / 2, y - 20); c.scale(punch, punch);
  label(c, fmt(lerp(from, to, k)) + suffix, 0, 0, 340, { color: s.main.gold, shiny: true, max: 580, stroke: 16 }); c.restore();
  label(c, name, W / 2, y + 205, 66, { color: s.pal.gold, max: 500 });
}

function stretch(c, s) {
  const go = s.cue('stretch', s.dur * 0.35), gone = s.cue('dissolve', s.dur * 0.7);
  s.gl('tunnel', [s.t * 2.2, 0.5, 0, -1.02], [0.75, 0.14]);
  speedLines(c, s.t, W / 2, 1980, s.pal.hot, 50, 1.6);
  const img = astronaut(s.t), pull = smooth(ramp(s.t, 0.6, go)) * 0.22 + smooth(ramp(s.t, go, gone + 0.5)) * 1.15;
  const melt = smooth(ramp(s.t, gone - 0.1, gone + 1.5)), shake = 5 * pull;
  // Slice the sprite and spread the slices: feet travel furthest and get thinnest.
  const top = lerp(520, 330, ramp(pull, 0, 1.37)), row = (v) => top + 610 * v + 1050 * pull * v ** 2.1, N = 150;
  const slim = (v) => 0.84 * lerp(1, 0.07 + 0.42 * (1 - v) ** 2, ramp(pull * (0.45 + v), 0, 1.35));
  const cx = (v) => W / 2 + Math.sin(s.t * 9 + v * 7) * shake * v + Math.sin(s.t * 1.4) * 20 * (1 - v);
  for (let i = 0; i < N; i++) {
    const v = i / N, y0 = row(v), y1 = row((i + 1) / N), w = 480 * slim(v);
    const a = 1 - smooth(ramp(melt * 1.5 - (1 - v) * 0.5, 0, 0.9));
    if (a <= 0 || y0 > H) continue;
    c.globalAlpha = a; c.drawImage(img, 0, v * 760, 480, 760 / N, cx(v) - w / 2, y0, w, y1 - y0 + 1.5);
  }
  c.globalAlpha = 1; c.save(); c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 1700; i++) {
    const v = rand(i), born = gone - 0.1 + (1 - v) * 1.0 + rand(i, 1) * 0.5, age = s.t - born; if (age < 0) continue;
    const life = age % 1.3, x = cx(v) + (rand(i, 2) - 0.5) * 420 * slim(v) + Math.sin(life * 5 + i) * 26 * life;
    const y = row(v) + life * life * 1100, z = 3 + 6 * rand(i, 4); if (y > H) continue;
    c.fillStyle = alpha([s.pal.gold, '#ffffff', s.pal.hot][i % 3], (1 - life / 1.3) * 0.95); c.fillRect(x, y, z * 0.7, z * (1 + life * 4));
  }
  c.restore();
}

const shapes = {};
function points(text, n) {
  if (shapes[text]) return shapes[text];
  const k = canvas(W, 1000), g = k.getContext('2d', { willReadFrequently: true });
  label(g, text, W / 2, 500, 860, { max: 900 });
  const d = g.getImageData(0, 0, W, 1000).data, hits = [];
  for (let y = 0; y < 1000; y += 4) for (let x = 0; x < W; x += 4) if (d[(y * W + x) * 4 + 3] > 128) hits.push([x, y + 330]);
  return (shapes[text] = Array.from({ length: n }, (_, i) => hits[Math.floor(rand(i, 9) * hits.length)]));
}

function particles(c, s) {
  const N = 6500, form = s.cue('form', s.dur * 0.35), pts = points(s.params.text ?? '?', N), cy = 830;
  c.fillStyle = '#020208'; c.fillRect(0, 0, W, H);
  const fall = smooth(ramp(s.t, 0, form)) ** 1.5, burst = Math.max(0, s.t - form), settle = outExpo(ramp(burst, 0, 1.6));
  const halo = c.createRadialGradient(W / 2, cy, 0, W / 2, cy, 760);
  halo.addColorStop(0, alpha(s.pal.hot, 0.32 + 0.6 * Math.exp(-burst * 5) * (burst > 0))); halo.addColorStop(1, alpha(s.pal.hot, 0));
  c.fillStyle = halo; c.fillRect(0, 0, W, H);
  c.save(); c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < N; i++) {
    let x, y;
    if (s.t < form) {                                       // spiral down to a single point
      const r = (180 + 900 * rand(i, 1)) * (1 - fall), q = rand(i, 2) * TAU + s.t * 1.2 + 7 * fall * (0.6 + rand(i, 3));
      x = W / 2 + Math.cos(q) * r; y = cy + Math.sin(q) * r * 0.75;
    } else {                                                // explode, then settle into the shape
      const q = rand(i, 4) * TAU, r = 900 * rand(i, 5) ** 0.6 * outExpo(ramp(burst, 0, 0.5)) * (1 - settle);
      const wob = 5 + 5 * Math.sin(s.t * 1.5 + pts[i][1] * 0.012);
      x = lerp(W / 2, pts[i][0], settle) + Math.cos(q + burst * 2) * r + Math.sin(s.t * 2.4 + i) * wob;
      y = lerp(cy, pts[i][1], settle) + Math.sin(q + burst * 2) * r + Math.cos(s.t * 2 + i * 1.7) * wob;
    }
    const z = 2.5 + 4 * rand(i, 6);
    c.fillStyle = alpha(i % 9 === 0 ? '#ffffff' : i % 3 ? s.pal.gold : s.pal.hot, 0.45 + 0.5 * rand(i, 7) * (0.7 + 0.3 * Math.sin(s.t * 6 + i)));
    c.fillRect(x, y, z, z);
  }
  c.restore();
  if (burst > 0 && burst < 0.9) {
    c.strokeStyle = alpha('#ffffff', 0.9 - burst); c.lineWidth = 22 * (1 - burst);
    c.beginPath(); c.arc(W / 2, cy, 1200 * outCubic(burst / 0.9), 0, TAU); c.stroke();
  }
}

function planet(c, s) {
  const { ocean = 0.5, clouds = 1, size = 0.36, grow = 1.25 } = s.params;
  s.gl('planet', [size * lerp(1, grow, smooth(s.p)), s.t * 0.22, ocean, clouds], [lerp(0.2, 1.5, s.p), 0.06]);
}

function bars(c, s) {
  // params.items: [{ label, value, show }], tallest wins the gold
  const { items = [], unit = '' } = s.params, top = Math.max(...items.map((i) => i.value)), base = 1110;
  s.gl('tunnel', [s.t * 0.5, 0.4, 0, 0.3], [0.32, 0.1]);
  const slot = 900 / items.length, w = Math.min(230, slot * 0.68);
  items.forEach((it, i) => {
    const k = outBack(ramp(s.t, 0.25 + i * 0.3, 1.15 + i * 0.3), 1.1), h = Math.max(10, 700 * (it.value / top) * k), x = 90 + slot * (i + 0.5);
    const best = it.value === top, col = best ? s.pal.gold : s.pal.cool, g = c.createLinearGradient(0, base - h, 0, base);
    g.addColorStop(0, col); g.addColorStop(1, alpha(col, 0.35));
    c.save(); if (best) { c.shadowColor = col; c.shadowBlur = 50; }
    c.fillStyle = g; c.beginPath(); c.roundRect(x - w / 2, base - h, w, h, [26, 26, 0, 0]); c.fill(); c.restore();
    label(c, it.show ?? fmt(it.value * clamp(k)) + unit, x, base - h - 62, 84, { max: slot - 16, stroke: 12, color: best ? s.pal.gold : '#fff' });
    label(c, it.label, x, base + 55, 56, { max: slot - 16, stroke: 10 });
  });
}

function image(c, s) {
  // Your own picture with a slow camera move. params.src is relative to the repo.
  const img = s.image(s.params.src), z = Math.max(W / img.width, H / img.height) * lerp(1.06, s.params.zoom ?? 1.25, smooth(s.p));
  c.drawImage(img, (W - img.width * z) / 2 + (s.params.pan ?? 40) * (s.p - 0.5), (H - img.height * z) / 2, img.width * z, img.height * z);
  c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(0, 0, W, H);
}

export const VISUALS = { blackhole, well, clocks, tunnel, counter, stretch, particles, planet, bars, image };
