import { GL } from './shaders.js';
import { STYLES, drawCaptions } from './captions.js';
import { VISUALS } from './visuals.js';
import { W, H, TAU, clamp, lerp, ramp, outExpo, rand, alpha, canvas, label } from './kit.js';

export async function createPlayer(target, data, { scale = 1, quality = 0.7 } = {}) {
  await Promise.all([document.fonts.load('80px Anton'), document.fonts.load('900 80px Montserrat')]);
  target.width = Math.round(W * scale / 2) * 2; target.height = Math.round(H * scale / 2) * 2;
  const out = target.getContext('2d', { alpha: false });
  const stage = canvas(target.width, target.height), c = stage.getContext('2d', { alpha: false });
  const gl = new GL(Math.round(W * quality * scale), Math.round(H * quality * scale));
  const small = canvas(135, 240), glow = canvas(135, 240), sc = small.getContext('2d'), gc = glow.getContext('2d');
  const pal = { gold: '#ffb52e', hot: '#ff5a1f', cool: '#5aa9ff', ...data.palette };

  const images = {};
  for (const { visual, params } of data.scenes) {
    if (!VISUALS[visual]) throw new Error(`Unknown visual "${visual}". Available: ${Object.keys(VISUALS).join(', ')}`);
    if (visual !== 'image') continue;
    const img = images[params.src] = new Image();
    img.src = '/' + params.src;
    await img.decode().catch(() => { throw new Error(`Cannot load image ${params.src}`); });
  }
  const grain = Array.from({ length: 4 }, (_, k) => {
    const g = canvas(256, 256), x = g.getContext('2d'), d = x.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = rand(i, k) * 255; d.data[i * 4 + 3] = 16; }
    x.putImageData(d, 0, 0);
    return g;
  });

  function callouts(s) {
    for (const co of s.scene.callouts) {
      const age = s.t - co.at, left = co.until - s.t;
      if (age < 0 || left < 0) continue;
      const k = clamp(age / 0.22), z = lerp(2.6, 1, outExpo(k)) * (1 + 0.02 * age), fade = Math.min(k * 2, left / 0.12, 1);
      c.save(); c.globalAlpha = fade; c.translate(W / 2, co.y ?? 430); c.rotate((1 - outExpo(k)) * -0.12); c.scale(z, z);
      label(c, co.text, 0, 0, co.size ?? 170, { max: 900, stroke: 22, color: co.color ?? '#fff', glow: 0 });
      const w = 440 * outExpo(ramp(age, 0.12, 0.5));
      c.fillStyle = pal.gold; c.fillRect(-w / 2, (co.size ?? 170) * 0.68, w, 12);
      c.restore();
    }
  }

  function hud(T) {
    if (data.hud !== 'countdown') return;
    const left = Math.max(0, data.duration - T), sec = Math.ceil(left - 1e-6), beat = Math.exp(-(1 - (left % 1 || 1)) * 7), hurry = left < 10;
    c.save(); c.translate(W / 2, 222); c.scale(1 + 0.05 * beat, 1 + 0.05 * beat);
    c.beginPath(); c.roundRect(-128, -43, 256, 86, 43); c.fillStyle = '#05060fc8'; c.fill();
    c.lineWidth = 5; c.strokeStyle = hurry ? '#ff3b30' : pal.gold; c.stroke();
    c.beginPath(); c.arc(-82, 0, 11, 0, TAU); c.fillStyle = alpha('#ff3b30', 0.35 + 0.65 * beat); c.fill();
    c.font = '58px Anton'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = hurry ? '#ff3b30' : '#fff';
    c.fillText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, 26, 4); c.restore();
  }

  function render(T) {
    T = clamp(T, 0, data.duration - 1e-4);
    const n = data.scenes.findLastIndex((x) => T >= x.start), scene = data.scenes[n], dur = scene.end - scene.start, t = T - scene.start;
    const s = {
      scene, t, T, dur, p: clamp(t / dur), params: scene.params, main: pal, pal: { ...pal, ...scene.palette },
      cue: (name, fallback) => scene.cues[name] ?? fallback, image: (src) => images[src],
      gl: (name, a, b) => { c.imageSmoothingQuality = 'high'; c.drawImage(gl.draw(name, T, s.pal, a, b), 0, 0, W, H); },
    };
    c.setTransform(target.width / W, 0, 0, target.height / H, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    VISUALS[scene.visual](c, s);

    // Bloom: square the picture to isolate highlights, blur small, add back.
    sc.globalCompositeOperation = 'copy'; sc.drawImage(stage, 0, 0, 135, 240);
    sc.globalCompositeOperation = 'multiply'; sc.drawImage(small, 0, 0);
    gc.globalCompositeOperation = 'copy'; gc.filter = 'blur(5px)'; gc.drawImage(small, 0, 0); gc.filter = 'none';
    c.save(); c.globalCompositeOperation = 'screen'; c.globalAlpha = 0.55; c.drawImage(glow, 0, 0, W, H); c.restore();

    // Camera: punch in at each cut, rush forward just before the next, shake on hits.
    const enter = n ? Math.exp(-t * 9) : 0, leave = n < data.scenes.length - 1 ? ramp(t, dur - 0.16, dur) ** 2 : 0;
    let jolt = Math.exp(-t * 6);
    for (const co of scene.callouts) if (t >= co.at) jolt = Math.max(jolt, 0.8 * Math.exp(-(t - co.at) * 8));
    const zoom = 1 + 0.03 * jolt + 0.22 * enter + 0.3 * leave, blur = 0.2 * enter + 0.3 * leave;
    out.setTransform(target.width / W, 0, 0, target.height / H, 0, 0); out.globalAlpha = 1; out.globalCompositeOperation = 'source-over';
    // Cuts alternate between a rush, a whip pan and a roll.
    const kind = leave > 0 ? (n + 1) % 3 : n % 3, push = leave > 0 ? -leave : enter, layers = blur > 0.008 ? 8 : 1;
    for (let i = 0; i < layers; i++) {
      const f = layers > 1 ? i / (layers - 1) : 0, dx = 24 * jolt * Math.sin(T * 71), dy = 24 * jolt * Math.cos(T * 83);
      const z = kind === 0 ? zoom + blur * f : zoom + 0.45 * Math.abs(push);
      out.save(); out.globalAlpha = 1 / (i + 1); out.translate(W / 2 + dx, H / 2 + dy);
      if (kind === 1) out.translate(push * W * (0.12 + 0.16 * f), 0);
      if (kind === 2) out.rotate(push * (0.12 + 0.16 * f));
      out.scale(z, z); out.drawImage(stage, -W / 2, -H / 2, W, H); out.restore();
    }
    out.globalAlpha = 1;

    // Text goes on its own pass so it stays sharp through the camera moves.
    c.clearRect(0, 0, W, H); c.drawImage(target, 0, 0, W, H);
    const shade = c.createRadialGradient(W / 2, H / 2, 620, W / 2, H / 2, 1220);
    shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.62)'); c.fillStyle = shade; c.fillRect(0, 0, W, H);
    if (enter > 0.02) { c.fillStyle = `rgba(255,240,215,${0.5 * enter * enter})`; c.fillRect(0, 0, W, H); }
    callouts(s); drawCaptions(c, scene.groups, t, { ...STYLES.gold, color: pal.gold, y: 1375 }); hud(T);
    c.fillStyle = c.createPattern(grain[Math.floor(T * 24) % 4], 'repeat'); c.globalCompositeOperation = 'overlay'; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
    out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(stage, 0, 0);
  }
  return { render, duration: data.duration };
}
