// Long video in, finished shorts out. Used by the app and by `gold.mjs clip`.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PYTHON, ROOT, launch, serve } from './web.mjs';

const COLORS = { gold: '#ffb52e', pop: '#3dff7c', box: '#7a3cff', neon: '#26e6ff', karaoke: '#ff4f8b', clean: '#ffffff' };
export const STYLES = Object.keys(COLORS), MOTION = ['calm', 'punchy', 'wild'], MUSIC = ['none', 'dark', 'epic', 'bright'];

function python(args, onMessage) {
  if (!existsSync(PYTHON)) throw new Error('Not set up yet. Run: ./setup.sh');
  return new Promise((ok, no) => {
    const p = spawn(PYTHON, [join(ROOT, 'src/clip.py'), ...args.map(String)], { cwd: ROOT });
    let errors = '';
    p.stderr.on('data', (d) => { errors = (errors + d).slice(-4000); });
    createInterface({ input: p.stdout }).on('line', (l) => { try { onMessage(JSON.parse(l)); } catch { /* not a progress line */ } });
    p.on('error', no);
    p.on('close', (code) => {
      if (!code) return ok();
      console.error(errors);
      no(new Error(errors.trim().split('\n').at(-1) || 'Something went wrong'));
    });
  });
}

export function check({ length, count, style = 'gold', music = 'none', motion = 'punchy' }) {
  const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
  if (!(length >= 10 && length <= 180)) bad('Length must be between 10 and 180 seconds.');
  if (!(Number.isInteger(count) && count >= 1 && count <= 20)) bad('Number of shorts must be between 1 and 20.');
  if (!STYLES.includes(style)) bad(`Style must be one of ${STYLES.join(', ')}.`);
  if (!MUSIC.includes(music)) bad(`Music must be one of ${MUSIC.join(', ')}.`);
  if (!MOTION.includes(motion)) bad(`Motion must be one of ${MOTION.join(', ')}.`);
  return { length, count, style, music, motion };
}

/** Draw the title and captions as transparent PNGs, several pages at once. */
async function drawOverlay(dir, job, seconds, onProgress) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { server, base } = await serve(), browser = await launch(), total = Math.round(seconds * 30);
  let next = 0, done = 0;
  try {
    await Promise.all([1, 2, 3].map(async () => {
      const page = await browser.newPage();
      await page.goto(`${base}/player/overlay.html`);
      await page.waitForFunction(() => window.setup);
      await page.evaluate((j) => window.setup(j), job);
      while (next < total) {
        const i = next++;
        await writeFile(join(dir, `${String(i).padStart(5, '0')}.png`), Buffer.from(await page.evaluate((t) => window.frame(t), i / 30), 'base64'));
        onProgress(++done / total);
      }
    }));
  } finally { await browser.close(); server.close(); }
}

/** Render clip `n` from an analysed video. */
export async function renderShort({ source, work, out, style = 'gold', music = 'none', motion = 'punchy' }, n, title, onProgress) {
  mkdirSync(out, { recursive: true });
  const plan = join(work, `plan-${n}.json`), layers = join(work, `layers-${n}`), file = join(out, `short-${n + 1}.mp4`);
  if (!existsSync(plan)) await python(['plan', source, work, n], () => {});
  onProgress(0.1);
  const { groups, length } = JSON.parse(readFileSync(plan));
  await drawOverlay(layers, { title, groups, style }, length, (p) => onProgress(0.1 + 0.35 * p));
  await python(['render', source, work, n, layers, music, motion, COLORS[style], file], (m) => m.progress && onProgress(0.45 + 0.55 * m.progress));
  rmSync(layers, { recursive: true, force: true });
  return file;
}

export async function makeShorts(options, update = () => {}) {
  const { source, work, out, smart } = options, { length, count, style, music, motion } = check(options);
  mkdirSync(work, { recursive: true });
  for (let i = 0; i < 20; i++) rmSync(join(work, `plan-${i}.json`), { force: true });
  let clips = [], note;
  await python(['find', source, work, length, count, smart ? 1 : 0], (m) => {
    if (m.clips) ({ clips, note } = m); else update({ stage: m.stage, progress: m.progress });
  });
  clips = clips.map((c) => ({ ...c, progress: 0 }));
  update({ clips, note });
  const queue = [...clips.entries()], average = () => clips.reduce((sum, c) => sum + c.progress, 0) / clips.length;
  update({ stage: clips.length > 1 ? `Making ${clips.length} shorts` : 'Making your short', progress: 0 });
  // Two at a time keeps every CPU core busy.
  await Promise.all([1, 2].map(async () => {
    while (queue.length) {
      const [n, c] = queue.shift();
      c.file = await renderShort({ source, work, out, style, music, motion }, n, c.title, (p) => { c.progress = p; update({ clips, progress: average() }); });
      c.progress = 1;
      update({ clips, progress: average() });
    }
  }));
  return clips;
}
