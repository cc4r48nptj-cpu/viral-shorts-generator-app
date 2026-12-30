import { W, TAU, ramp, outBack, outExpo, outCubic, clamp, lerp, metal, rand, alpha } from './kit.js';

// enter: rise (words float up in turn), pop (each word appears as it is said), fade
export const STYLES = {
  gold: { color: '#ffb52e', metallic: true, enter: 'rise', sparks: true },
  pop: { color: '#3dff7c', enter: 'pop', sparks: true },
  box: { color: '#7a3cff', enter: 'rise', box: true },
  neon: { color: '#26e6ff', enter: 'rise', neon: true, sparks: true },
  karaoke: { color: '#ff4f8b', enter: 'fade', sweep: true },
  clean: { color: '#ffffff', enter: 'fade', calm: true },
};
const LEAD = 0.05, HOLD = 0.4, ROW = 126, WIDEST = 900;
const FACE = 'Montserrat, "Noto Sans", sans-serif';

/** Measure a phrase once: every word gets its centre and width. */
function layout(c, g, calm) {
  const lines = [[]];
  let x = 0;
  for (const w of g) {
    const text = calm ? w.text : w.text.toUpperCase();
    let size = w.strong && !calm ? 112 : 80;
    c.font = `900 ${size}px ${FACE}`;
    let width = c.measureText(text).width;
    if (width > WIDEST) { size *= WIDEST / width; width = WIDEST; }
    if (x && x + width > WIDEST) { lines.push([]); x = 0; }
    lines.at(-1).push({ w, text, size, width, left: x });
    x += width + size * 0.36;
  }
  lines.forEach((line, row) => {
    const total = line.at(-1).left + line.at(-1).width;
    for (const p of line) { p.x = p.left + p.width / 2 - total / 2; p.y = (row - (lines.length - 1) / 2) * ROW; p.row = row; }
  });
  return lines.flat();
}

function sparks(c, p, age, color, seed) {
  if (age < 0 || age > 0.6) return;
  const k = age / 0.6;
  c.save(); c.translate(p.x, p.y); c.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const q = (i / 16) * TAU + rand(i, seed) * 0.5, far = 0.55 + 0.6 * rand(i, seed + 1);
    const rx = (p.width / 2 + 90) * far, ry = 135 * far, a = outCubic(k), b = outCubic(clamp(k * 1.25));
    c.strokeStyle = alpha(i % 3 ? color : '#ffffff', 1 - k); c.lineWidth = 9 * (1 - k) + 1;
    c.beginPath(); c.moveTo(Math.cos(q) * rx * (0.55 + 0.45 * a), Math.sin(q) * ry * (0.55 + 0.45 * a));
    c.lineTo(Math.cos(q) * rx * (0.55 + 0.6 * b), Math.sin(q) * ry * (0.55 + 0.6 * b)); c.stroke();
  }
  c.restore();
}

/** Word-by-word captions. `groups` hold words with start/end; t is on the same clock. */
export function drawCaptions(c, groups, t, { y, ...st }) {
  const i = groups.findLastIndex((g) => t >= g[0].start - LEAD);
  if (i < 0) return;
  const g = groups[i], next = groups[i + 1]?.[0].start - LEAD || Infinity, last = g.at(-1).end + HOLD, gone = Math.min(next, last);
  if (t >= gone) return;
  // Leave gracefully only when there is a pause; otherwise the next phrase takes over.
  const leaving = next > last ? ramp(t, last - 0.14, last) : 0, words = layout(c, g, st.calm), now = g.findLastIndex((w) => t >= w.start - 0.03);
  c.save(); c.translate(W / 2, y); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
  c.globalAlpha = 1 - leaving; c.scale(1 - 0.12 * leaving, 1 - 0.12 * leaving);

  if (st.box && now >= 0) {
    // One box that glides from word to word.
    const to = words[now], from = words[now - 1], k = outExpo(ramp(t, g[now].start - 0.03, g[now].start + 0.16));
    const glide = from && from.row === to.row, x = glide ? lerp(from.x, to.x, k) : to.x, w = glide ? lerp(from.width, to.width, k) : to.width * k;
    const h = (glide ? lerp(from.size, to.size, k) : to.size) * 1.2;
    c.save(); c.globalAlpha *= ramp(t, g[0].start - LEAD, g[0].start + 0.08); c.shadowColor = alpha(st.color, 0.7); c.shadowBlur = 34; c.fillStyle = st.color;
    c.beginPath(); c.roundRect(x - w / 2 - 20, to.y - h / 2, w + 40, h, 22); c.fill(); c.restore();
  }
  // The word being said is painted last, so it sits on top of its neighbours.
  const order = words.map((p, n) => [p, n]).sort((p, q) => (p[1] === now) - (q[1] === now));
  for (const [p, n] of order) {
    const { w, text, size, width } = p, age = t - w.start + 0.03, said = age >= 0, on = n === now;
    if (st.sparks && w.strong) sparks(c, p, age, st.color, i);
    let scale = 1, dy = 0, see = 1;
    if (st.enter === 'rise') {
      const k = ramp(t, g[0].start - LEAD + n * 0.035, g[0].start - LEAD + n * 0.035 + 0.2);
      scale = lerp(0.7, 1, outBack(k)); dy = 46 * (1 - outCubic(k)); see = clamp(k * 3);
    } else if (st.enter === 'pop') {
      const k = clamp(age / 0.16);
      scale = lerp(0.3, 1, outBack(k, 2.6)); see = said ? clamp(k * 4) : 0;
    } else see = clamp((t - g[0].start + LEAD) / 0.1);
    if (said && !st.calm) {
      // Ordinary words nudge; key words slam in and settle.
      scale *= 1 + (w.strong ? Math.min(0.22, 1040 / width - 1) : 0.1) * Math.exp(-age * (w.strong ? 9 : 12));
    }
    if (see <= 0) continue;
    c.save(); c.globalAlpha *= see; c.translate(p.x, p.y + dy); c.scale(scale, scale);
    if (w.strong && !st.calm && said) c.rotate(-0.035 * outExpo(clamp(age / 0.2)));
    c.font = `900 ${size}px ${FACE}`;
    const base = size * 0.36, lit = !st.box && !st.sweep && !st.calm && (on || (w.strong && said));
    c.shadowColor = 'rgba(0,0,0,.75)'; c.shadowBlur = 20; c.shadowOffsetY = 9;
    c.lineWidth = st.calm ? 13 : size * 0.24; c.strokeStyle = '#000';
    if (!(st.box && on)) c.strokeText(text, 0, base);
    c.shadowOffsetY = 0; c.shadowBlur = 0;
    if (st.neon && lit) {
      c.shadowColor = st.color; c.shadowBlur = 44; c.lineWidth = 7; c.strokeStyle = st.color; c.strokeText(text, 0, base);
      c.fillStyle = '#fff'; c.fillText(text, 0, base);
    } else {
      if (lit) { c.shadowColor = st.color; c.shadowBlur = 20; }
      c.fillStyle = lit ? (st.metallic ? metal(c, st.color, -base, base) : st.color) : '#fff';
      c.fillText(text, 0, base);
    }
    c.shadowBlur = 0;
    if (st.sweep && said) {
      // Colour fills each word in time with the voice.
      const done = clamp((t - w.start) / Math.max(0.12, w.end - w.start));
      c.save(); c.beginPath(); c.rect(-width / 2 - 4, -size, (width + 8) * done, size * 2); c.clip();
      c.fillStyle = st.color; c.fillText(text, 0, base); c.restore();
    }
    if (st.metallic && w.strong && age > 0.12 && age < 0.62) {
      // A glint runs across the letters.
      const x = lerp(-width * 0.7, width * 0.7, (age - 0.12) / 0.5), shine = c.createLinearGradient(x - 60, -20, x + 60, 20);
      shine.addColorStop(0, '#ffffff00'); shine.addColorStop(0.5, '#ffffffe6'); shine.addColorStop(1, '#ffffff00');
      c.fillStyle = shine; c.fillText(text, 0, base);
    }
    c.restore();
  }
  c.restore();
}

/** The hook title over the first seconds, on a white card with a marker sweep. Centred on y. */
export function drawTitle(c, title, t, y, color = '#ffb52e', until = 4) {
  if (!title || t > until) return;
  const leave = ramp(t, until - 0.3, until) ** 2;
  c.save(); c.font = `900 62px ${FACE}`;
  // Fewest lines first, then the narrowest width that keeps them: no lonely last word.
  const wrap = (max) => title.split(/\s+/).reduce((lines, word) => {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (lines.at(-1) && c.measureText(longer).width > max) lines.push(word); else lines[lines.length - 1] = longer;
    return lines;
  }, ['']);
  let lines = wrap(800);
  for (let max = 760; max > 240; max -= 40) { const tighter = wrap(max); if (tighter.length > lines.length) break; lines = tighter; }
  const widths = lines.map((l) => c.measureText(l).width), fit = Math.min(1, 3 / lines.length, 860 / Math.max(...widths));
  const w = Math.max(...widths) + 90, h = lines.length * 80 + 46;
  // The first frame is the thumbnail, so the card is already readable there.
  const size = fit * lerp(0.88, 1, outBack(clamp(t / 0.4), 2.2)) * (1 - 0.25 * leave);
  c.globalAlpha = 1 - leave; c.translate(W / 2, y + 40 * leave); c.scale(size, size); c.rotate(-0.045 * Math.exp(-t * 7) - 0.012);
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 34; c.shadowOffsetY = 12;
  c.fillStyle = '#fff'; c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 28); c.fill(); c.shadowColor = 'transparent';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((l, n) => {
    const at = (n - (lines.length - 1) / 2) * 80;
    if (n === lines.length - 1) {
      const k = outCubic(ramp(t, 0.35, 0.8)), long = widths[n] + 32;
      c.fillStyle = color; c.beginPath(); c.roundRect(-long / 2, at - 35, long * k, 70, 12); c.fill();
    }
    c.fillStyle = '#0b0c12'; c.fillText(l, 0, at + 3);
  });
  c.restore();
}
