#!/usr/bin/env node
// Gold Shorts: script JSON in, finished vertical video out.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { makeShorts } from './src/pipeline.mjs';
import { PYTHON, ROOT, launch, serve } from './src/web.mjs';

const HELP = `Gold Shorts

  npm start                               open the app

Long video to shorts, without the app
  node gold.mjs clip <video.mp4> --length 45 --count 5
      --style gold|pop|box|neon|karaoke|clean  --motion calm|punchy|wild
      --music none|dark|epic|bright  --smart

Animated shorts from a script
  node gold.mjs make <script.json>        render the finished MP4
  node gold.mjs preview <script.json>     watch it in the browser, no render
  node gold.mjs still <script.json> 3 12  save frames at those seconds
  node gold.mjs new <name>                start a new script from the template

Options for make
  --draft        fast half-size render at 15 fps
  --fps 60       smoother motion (default 30)
  --workers 4    parallel browsers (default: half your CPU cores)`;

const die = (msg) => { console.error(`\n✗ ${msg}`); process.exit(1); };

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT });
  if (r.error || r.status !== 0) die(`${basename(cmd)} failed${r.error ? `: ${r.error.message}` : ''}`);
}

function audio(script) {
  if (!script) die('Which script? e.g. shorts/black-hole.json');
  if (!existsSync(script)) die(`No such file: ${script}`);
  if (!existsSync(PYTHON)) die('Not set up yet. Run: ./setup.sh');
  const dir = join(ROOT, 'out', basename(script, '.json'));
  mkdirSync(dir, { recursive: true });
  console.log('● Voice, music and subtitles');
  run(PYTHON, [join(ROOT, 'src/audio.py'), resolve(script), dir]);
  return dir;
}

async function openPage(base, dir, scale) {
  const browser = await launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(`\n✗ ${e.message}`); process.exitCode = 1; });
  await page.goto(`${base}/player/index.html?render&scale=${scale}&dir=${relative(ROOT, dir).split(sep).join('/')}`);
  await page.waitForFunction(() => window.frame || window.failed);
  const failed = await page.evaluate(() => window.failed);
  if (failed) { await browser.close(); throw new Error(failed); }
  return { browser, frame: async (t) => Buffer.from(await page.evaluate((x) => window.frame(x), t), 'base64') };
}

async function make(script, opt) {
  if (spawnSync('ffmpeg', ['-version']).error) die('ffmpeg is missing. Install it: https://ffmpeg.org/download.html');
  const fps = +(opt.fps ?? (opt.draft ? 15 : 30)), workers = +(opt.workers ?? Math.max(1, Math.ceil(availableParallelism() / 2)));
  if (!(fps > 0 && fps <= 120) || !(workers >= 1)) die('--fps and --workers must be positive numbers');
  const dir = audio(script), { duration } = JSON.parse(readFileSync(join(dir, 'timeline.json')));
  const total = Math.round(duration * fps), name = basename(dir), began = Date.now();
  const final = join(dir, `${name}${opt.draft ? '-draft' : ''}.mp4`), silent = join(dir, '.video.mp4');
  console.log(`● Drawing ${total} frames with ${workers} workers`);
  const { server, base } = await serve();

  // Workers grab whichever frame is next; a small buffer feeds ffmpeg in order.
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', `${fps}`, '-i', '-',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', opt.draft ? 'veryfast' : 'medium', '-crf', opt.draft ? '25' : '20',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
  const encoded = new Promise((ok, no) => ff.on('close', (code) => (code ? no(new Error('ffmpeg could not encode the video')) : ok())));
  encoded.catch(() => {});
  ff.stdin.on('error', () => {});
  const ready = new Map();
  let next = 0, written = 0;
  const flush = () => {
    for (; ready.has(written); written++) { ff.stdin.write(ready.get(written)); ready.delete(written); }
    const eta = Math.round(((Date.now() - began) / 1000 / Math.max(1, written)) * (total - written));
    if (process.stdout.isTTY) process.stdout.write(`\r  ${written}/${total}  about ${eta}s left   `);
    else if (written % 150 < workers) console.log(`  ${written}/${total}  about ${eta}s left`);
  };
  await Promise.all(Array.from({ length: Math.min(workers, total) }, async () => {
    const page = await openPage(base, dir, opt.draft ? 0.5 : 1);
    while (next < total) { const i = next++; ready.set(i, await page.frame(i / fps)); flush(); }
    await page.browser.close();
  }));
  ff.stdin.end();
  await encoded;
  server.close();
  console.log('\n● Mastering');
  run('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', join(dir, 'mix.wav'), '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000',
    '-c:a', 'aac', '-b:a', '256k', '-t', `${duration}`, '-movflags', '+faststart', final]);
  rmSync(silent);
  console.log(`\n✓ ${relative(process.cwd(), final)}  (${duration.toFixed(1)}s video, made in ${Math.round((Date.now() - began) / 1000)}s)`);
}

async function still(script, times) {
  if (!times.length || times.some((t) => !(+t >= 0))) die('Give one or more times in seconds, e.g. still shorts/black-hole.json 3 12');
  const dir = audio(script), { server, base } = await serve(), page = await openPage(base, dir, 1);
  for (const t of times) { const f = join(dir, `still-${t}.jpg`); writeFileSync(f, await page.frame(+t)); console.log(`  ${relative(process.cwd(), f)}`); }
  await page.browser.close(); server.close();
}

async function preview(script) {
  const dir = audio(script), { base } = await serve();
  console.log(`\nOpen ${base}/player/index.html?dir=${relative(ROOT, dir).split(sep).join('/')}\nCtrl+C to stop`);
}

async function clip(source, o) {
  const length = +(o.length ?? 30), count = +(o.count ?? 3);
  if (!source || !existsSync(source)) die('Which video? e.g. clip podcast.mp4 --length 45');
  const work = join(ROOT, '.cache/jobs', basename(source).replace(/[^\w.-]/g, '_') + '-' + statSync(source).size), out = join(ROOT, 'out', basename(source).replace(/\.[^.]+$/, ''));
  let last = '';
  const clips = await makeShorts({ source: resolve(source), work, out, length, count, style: o.style, music: o.music, motion: o.motion, smart: o.smart }, (s) => {
    if (s.note && !s.stage) console.log(`! ${s.note}`);
    if (s.stage && s.stage !== last) console.log(`● ${(last = s.stage)}`);
  });
  for (const c of clips) console.log(`✓ ${relative(process.cwd(), c.file)}  hook score ${c.score}  ${c.title}`);
}

function create(name) {
  if (!/^[a-z0-9-]+$/.test(name ?? '')) die('Give a name using a-z, 0-9 and dashes, e.g. new deep-ocean');
  const file = join(ROOT, 'shorts', `${name}.json`);
  if (existsSync(file)) die(`${file} already exists`);
  writeFileSync(file, readFileSync(join(ROOT, 'shorts/template.json')));
  console.log(`✓ ${relative(process.cwd(), file)}\nEdit it, then: node gold.mjs make shorts/${name}.json`);
}

const { values, positionals: [command, script, ...rest] } = parseArgs({
  allowPositionals: true, options: { draft: { type: 'boolean' }, fps: { type: 'string' }, workers: { type: 'string' }, length: { type: 'string' }, count: { type: 'string' }, style: { type: 'string' }, music: { type: 'string' }, motion: { type: 'string' }, smart: { type: 'boolean' } },
});
try {
  if (command === 'make') await make(script, values);
  else if (command === 'still') await still(script, rest);
  else if (command === 'preview') await preview(script);
  else if (command === 'clip') await clip(script, values);
  else if (command === 'new') create(script);
  else console.log(HELP);
} catch (e) { die(e.message); }
