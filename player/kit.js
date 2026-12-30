// Small drawing helpers shared by all visuals. Canvas space is always 1080x1920.
export const W = 1080, H = 1920, TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, x) => a + (b - a) * x;
export const ramp = (x, a, b) => clamp((x - a) / (b - a));
export const smooth = (x) => x * x * (3 - 2 * x);
export const outCubic = (x) => 1 - (1 - x) ** 3;
export const outExpo = (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
export const outBack = (x, s = 1.9) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
export const rand = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7 + 1.3) * 43758.5453; return x - Math.floor(x); };
export const alpha = (hex, a) => hex + Math.round(clamp(a) * 255).toString(16).padStart(2, '0');
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Polished-metal version of a colour, as a vertical gradient from y0 to y1. */
export function metal(c, hex, y0, y1) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), g2 = c.createLinearGradient(0, y0, 0, y1);
  const to = (k, x) => `rgb(${[r, g, b].map((v, i) => Math.round(lerp(v, [255, 250, 225][i] * (k > 0) + [70, 24, 0][i] * (k < 0), x)))})`;
  [[0, to(1, 0.75)], [0.32, hex], [0.5, to(-1, 0.3)], [0.54, to(1, 0.6)], [0.75, hex], [1, to(-1, 0.42)]].forEach(([o, k]) => g2.addColorStop(o, k));
  return g2;
}

/** Big display text that shrinks to fit `max` pixels wide. */
export function label(c, text, x, y, size, { color = '#fff', max = 960, glow = 0, font = 'Anton', stroke = 0, shiny = false, align = 'center' } = {}) {
  c.save();
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.font = `${size}px ${font}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${(size * max) / w}px ${font}`;
  if (stroke) {
    c.lineWidth = stroke; c.lineJoin = 'round'; c.strokeStyle = '#000'; c.strokeText(text, x, y);
  }
  if (glow) { c.shadowColor = color; c.shadowBlur = glow; }
  c.fillStyle = shiny ? metal(c, color, y - size * 0.45, y + size * 0.45) : color;
  c.fillText(text, x, y);
  c.restore();
}

let sprite;
/** The astronaut in a 480x760 sprite, floating: limbs drift with time t. */
export function astronaut(t = 0) {
  sprite ??= canvas(480, 760);
  const c = sprite.getContext('2d'), sway = (speed, by, phase = 0) => Math.sin(t * speed + phase) * by;
  c.clearRect(0, 0, 480, 760);
  const wave = sway(5.2, 26), armL = [92 + sway(1.7, 6), 372 + sway(1.9, 10)], handL = [58 + wave, 262 + Math.abs(wave) * 0.3];
  const armR = [392 + sway(1.5, 8, 1), 390 + sway(1.8, 12, 2)], handR = [418 + sway(1.6, 14, 0.5), 480 + sway(2.1, 20, 1.4)];
  const kneeL = [186 + sway(2.3, 12), 590 + sway(2.3, 6, 1)], footL = [190 + sway(2.3, 26, -0.7), 684 + sway(2.3, 10)];
  const kneeR = [300 + sway(2.3, 12, 2.6), 588 + sway(2.3, 6, 3.6)], footR = [288 + sway(2.3, 26, 1.9), 684 + sway(2.3, 10, 2.6)];
  const suit = c.createLinearGradient(90, 0, 400, 0);
  [['0', '#8f9bb5'], ['.35', '#f7f9ff'], ['.65', '#dfe5f2'], ['1', '#6d7896']].forEach(([o, k]) => suit.addColorStop(+o, k));
  const limb = (pts, w) => {
    c.lineCap = c.lineJoin = 'round';
    for (const [style, d] of [['#29304a', 10], [suit, 0]]) {
      c.strokeStyle = style; c.lineWidth = w + d;
      c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke();
    }
  };
  const box = (x, y, w, h, r, fill) => {
    c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill();
    c.lineWidth = 5; c.strokeStyle = '#29304a'; c.stroke();
  };
  const disc = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); };
  box(128, 250, 224, 236, 44, '#56607d');                         // backpack
  limb([[176, 310], armL, handL], 58);                    // arms, one waving
  limb([[304, 310], armR, handR], 58);
  limb([[204, 480], kneeL, footL], 70);                  // legs
  limb([[276, 480], kneeR, footR], 70);
  box(footL[0] - 48, footL[1] - 10, 92, 52, 22, '#ffb21e'); box(footR[0] - 44, footR[1] - 10, 92, 52, 22, '#ffb21e');
  disc(...handL, 37, '#ffb21e'); disc(...handR, 37, '#ffb21e');
  c.beginPath(); c.roundRect(152, 262, 176, 242, 58); c.fillStyle = suit; c.fill();
  c.lineWidth = 5; c.strokeStyle = '#29304a'; c.stroke();
  box(186, 356, 108, 74, 14, '#2c3553');                           // chest panel
  disc(210, 380, 9, '#ff5a4d'); disc(240, 380, 9, '#ffc533'); disc(270, 380, 9, '#57e08a');
  c.fillStyle = '#7fd0ff'; c.fillRect(202, 402, 76, 12);
  c.fillStyle = '#ffb21e'; c.fillRect(154, 456, 172, 16);          // belt
  disc(240, 160, 134, '#29304a');                                  // helmet
  const shell = c.createRadialGradient(200, 100, 20, 240, 160, 134);
  shell.addColorStop(0, '#fff'); shell.addColorStop(1, '#a4afc9');
  disc(240, 160, 128, shell);
  const visor = c.createLinearGradient(150, 80, 330, 250);
  [['0', '#ffe39a'], ['.3', '#e8890f'], ['.65', '#4a1d3f'], ['1', '#0d1230']].forEach(([o, k]) => visor.addColorStop(+o, k));
  c.beginPath(); c.ellipse(240, 168, 98, 82, 0, 0, TAU); c.fillStyle = visor; c.fill();
  c.lineWidth = 9; c.strokeStyle = '#ffb21e'; c.stroke();
  c.beginPath(); c.ellipse(206, 134, 34, 15, -0.6, 0, TAU); c.fillStyle = '#ffffffcc'; c.fill();
  c.beginPath(); c.arc(240, 168, 76, 0.2, 1.1); c.lineWidth = 7; c.strokeStyle = '#ffffff44'; c.stroke();
  return sprite;
}

/** Draw the astronaut centred at x,y. */
export function drawAstronaut(c, x, y, scale, angle = 0, img = astronaut()) {
  c.save(); c.translate(x, y); c.rotate(angle); c.scale(scale, scale);
  c.drawImage(img, -img.width / 2, -img.height / 2); c.restore();
}

/** Speed lines converging on a point. */
export function speedLines(c, t, cx, cy, color, n = 60, rate = 1.4) {
  c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const k = 1 - ((t * rate * (0.6 + rand(i, 1)) + rand(i, 2)) % 1), ang = rand(i, 3) * TAU, r = 90 + 1250 * k * k;
    c.strokeStyle = alpha(color, 0.65 * Math.sin(k * Math.PI)); c.lineWidth = 1 + 5 * k;
    c.beginPath(); c.moveTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
    c.lineTo(cx + Math.cos(ang) * (r + 190 * k), cy + Math.sin(ang) * (r + 190 * k)); c.stroke();
  }
  c.restore();
}
