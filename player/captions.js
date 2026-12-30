import { W, ramp, outBack, outExpo, clamp, lerp, metal } from './kit.js';

export const STYLES = {
  gold: { color: '#ffb52e', metallic: true },
  pop: { color: '#3dff7c' },
  box: { color: '#7a3cff', box: true },
  clean: { color: '#ffffff', calm: true },
};

/** Word-by-word captions. `groups` hold words with start/end; t is on the same clock. */
export function drawCaptions(c, groups, t, { y: centre, color = '#ffb52e', metallic = true, box = false, calm = false }) {
  const i = groups.findLastIndex((g) => t >= g[0].start - 0.06);
  if (i < 0) return;
  const g = groups[i], end = g.at(-1).end, next = groups[i + 1]?.[0].start ?? Infinity;
  if (t > Math.min(next, end + 0.45)) return;
  c.save(); c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.lineJoin = 'round';
  // Lay out: strong words are larger; wrap when a phrase is too wide.
  const font = (w, k = 1) => `900 ${(w.strong && !calm ? 108 : 78) * k}px Montserrat, "Noto Sans", sans-serif`;
  const lines = [[]];
  let x = 0;
  for (const w of g) {
    const text = calm ? w.text : w.text.toUpperCase();
    c.font = font(w);
    let width = c.measureText(text).width, k = 1;
    if (width > 900) { k = 900 / width; width = 900; }
    if (x && x + width > 900) { lines.push([]); x = 0; }
    lines.at(-1).push({ w, text, x, width, k });
    x += width + 34;
  }
  const intro = calm ? 1 : outBack(ramp(t, g[0].start - 0.06, g[0].start + 0.1), 2.4);
  lines.forEach((line, row) => {
    const total = line.at(-1).x + line.at(-1).width, y = centre + (row - (lines.length - 1) / 2) * 122;
    for (const { w, text, x: left, width, k } of line) {
      const after = g[g.indexOf(w) + 1]?.start ?? end + 0.45, said = t >= w.start - 0.03, on = said && t < after - 0.03;
      const pop = on && !calm ? 1 + 0.09 * Math.exp(-(t - w.start + 0.03) * 11) : 1;
      c.save();
      c.translate(W / 2 + (left + width / 2 - total / 2) * intro, y - 30); c.scale(intro * pop, intro * pop);
      if (on && !box && !calm) c.rotate(-0.018);
      c.font = font(w, k); c.globalAlpha = said ? 1 : 0.62;
      if (box && on) {
        const h = w.strong ? 124 : 98;
        c.fillStyle = color; c.beginPath(); c.roundRect(-width / 2 - 18, -h / 2, width + 36, h, 20); c.fill();
      }
      c.shadowColor = 'rgba(0,0,0,.8)'; c.shadowBlur = 18; c.shadowOffsetY = 8;
      if (!(box && on)) { c.lineWidth = calm ? 14 : 22; c.strokeStyle = '#000'; c.strokeText(text, -width / 2, 30); }
      c.shadowOffsetY = 0; c.shadowColor = color; c.shadowBlur = on && !box && !calm ? 16 : 0;
      const lit = !box && (on || (w.strong && said));
      c.fillStyle = lit ? (metallic ? metal(c, color, -30, 32) : color) : '#fff';
      c.fillText(text, -width / 2, 30);
      c.restore();
    }
  });
  c.restore();
}

/** The hook title shown over the first seconds, on a white card. Centred on y. */
export function drawTitle(c, title, t, y, until = 4) {
  if (!title || t > until) return;
  const k = outExpo(clamp(t / 0.35)), out = ramp(t, until - 0.25, until);
  c.save(); c.font = '900 62px Montserrat, "Noto Sans", sans-serif';
  const lines = [''];
  for (const word of title.split(/\s+/)) {
    const next = (lines.at(-1) + ' ' + word).trim();
    if (lines.at(-1) && c.measureText(next).width > 800) lines.push(word); else lines[lines.length - 1] = next;
  }
  const fit = lines.length > 3 ? 3 / lines.length : 1, w = Math.min(960, Math.max(...lines.map((l) => c.measureText(l).width)) + 90), h = lines.length * 80 + 44;
  // The first frame is the thumbnail, so the title is already readable there.
  const size = lerp(0.9, 1, k) * fit;
  c.globalAlpha = 1 - out; c.translate(W / 2, y - 30 * out); c.scale(size, size);
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 30; c.shadowOffsetY = 10;
  c.fillStyle = '#fff'; c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, 26); c.fill(); c.shadowColor = 'transparent';
  c.fillStyle = '#0b0c12'; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((l, i) => c.fillText(l, 0, (i - (lines.length - 1) / 2) * 80 + 3, w - 50));
  c.restore();
}
