// The app: a small web page on your own computer.
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { basename, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { check, makeShorts, renderShort } from '../src/pipeline.mjs';
import { ROOT, sendFile, serve } from '../src/web.mjs';

const JOBS = join(ROOT, '.cache/jobs'), VIDEO = ['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi', '.mpg', '.mpeg', '.ts'];
const port = +(process.env.PORT ?? 4600), jobs = new Map();
// In GitHub Codespaces the app is reached through this one private address.
const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: DOMAIN } = process.env;
const remote = CODESPACE_NAME && DOMAIN ? `${CODESPACE_NAME}-${port}.${DOMAIN}` : null;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const reply = (res, data) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); return true; };

async function body(req) {
  let text = '';
  for await (const part of req) if ((text += part).length > 1e5) fail(413, 'Too much data');
  try { return JSON.parse(text); } catch { return fail(400, 'Bad request'); }
}

function find(id) {
  if (!/^[a-f0-9]{16}$/.test(id ?? '')) fail(404, 'Unknown video');
  if (jobs.has(id)) return jobs.get(id);
  const meta = join(JOBS, id, 'video.json');
  if (!existsSync(meta)) fail(404, 'Unknown video');
  const job = { id, ...JSON.parse(readFileSync(meta)), state: 'ready' };
  jobs.set(id, job);
  return job;
}

const view = (j) => ({
  id: j.id, name: j.name, state: j.state, stage: j.stage, progress: j.progress, note: j.note, error: j.error,
  clips: j.clips?.map(({ file, ...c }, n) => ({ ...c, url: file && !c.busy ? `/api/video/${j.id}/${n}?v=${c.version ?? 0}` : null })),
});

async function api(req, res, path) {
  // Only this page may talk to the app: refuse other websites and other hosts.
  const { origin, host = '' } = req.headers;
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) && !(remote && host === remote)) fail(403, 'Forbidden');
  if (req.method !== 'GET' && origin !== `http://${host}` && !(remote && origin === `https://${remote}`)) fail(403, 'Forbidden');
  if (path === '/') { sendFile(req, res, join(ROOT, 'app/index.html')); return true; }
  if (!path.startsWith('/api/')) return path.startsWith('/player/') ? false : fail(404, 'Not found');
  const [, , what, id, n] = path.split('/');

  if (what === 'upload' && req.method === 'POST') {
    const name = basename(decodeURIComponent(req.headers['x-name'] ?? 'video.mp4')), ext = extname(name).toLowerCase();
    if (!VIDEO.includes(ext)) fail(400, `Please choose a video file (${VIDEO.map((v) => v.slice(1)).join(', ')}).`);
    // The page sends big videos in parts, so a dropped connection only repeats one part.
    const offset = +req.headers['x-offset'], size = +req.headers['x-size'], upload = id ?? randomBytes(8).toString('hex');
    if (!/^[a-f0-9]{16}$/.test(upload) || !(offset >= 0) || !(size > 0)) fail(400, 'Bad request');
    const dir = join(JOBS, upload), file = join(dir, `source${ext}`), part = `${file}.part`;
    if (!id) mkdirSync(dir, { recursive: true });
    if (id && (!existsSync(part) || statSync(part).size < offset)) fail(409, 'The upload was interrupted. Please add the video again.');
    await pipeline(req, createWriteStream(part, { flags: id ? 'r+' : 'w', start: offset }));
    if (statSync(part).size < size) return reply(res, { id: upload });
    renameSync(part, file);
    writeFileSync(join(dir, 'video.json'), JSON.stringify({ name, source: file }));
    return reply(res, { ...view(find(upload)), ready: true });
  }
  if (what === 'make' && req.method === 'POST') {
    const job = find(id), ask = await body(req), options = check({ ...ask, length: +ask.length, count: +ask.count });
    if ([...jobs.values()].some((j) => j.state === 'working')) fail(409, 'Already working on a video. Wait for it to finish.');
    Object.assign(job, { state: 'working', stage: 'Starting', progress: 0, note: null, error: null, clips: null, options });
    makeShorts({ ...options, smart: !!ask.smart, source: job.source, work: join(JOBS, id), out: join(JOBS, id, 'shorts') }, (s) => Object.assign(job, s))
      .then((clips) => Object.assign(job, { state: 'done', clips }), (e) => Object.assign(job, { state: 'failed', error: e.message }));
    return reply(res, view(job));
  }
  if (what === 'retitle' && req.method === 'POST') {
    const job = find(id), clip = job.clips?.[+n], { title } = await body(req);
    if (!clip || job.state !== 'done') fail(409, 'Not ready yet');
    if (typeof title !== 'string' || title.length > 120) fail(400, 'Titles can have up to 120 characters.');
    Object.assign(job, { state: 'working', stage: 'Updating the title', progress: 0 });
    Object.assign(clip, { busy: true, progress: 0 });
    renderShort({ ...job.options, source: job.source, work: join(JOBS, id), out: join(JOBS, id, 'shorts') }, +n, title.trim(), (p) => { job.progress = clip.progress = p; })
      .then(() => { clip.title = title.trim(); clip.version = (clip.version ?? 0) + 1; }, (e) => { job.note = e.message; })
      .finally(() => { clip.busy = false; clip.progress = 1; job.state = 'done'; });
    return reply(res, view(job));
  }
  if (what === 'job') return reply(res, view(find(id)));
  if (what === 'video') {
    const job = find(id), clip = job.clips?.[+n];
    if (!clip?.file) fail(404, 'Not ready yet');
    const stem = job.name.replace(/\.[^.]+$/, '').replace(/[^\w -]+/g, '').trim() || 'video';
    const save = new URL(req.url, 'http://x').searchParams.has('save');
    sendFile(req, res, clip.file, save ? { 'Content-Disposition': `attachment; filename="${stem} short ${+n + 1}.mp4"` } : {});
    return true;
  }
  return fail(404, 'Not found');
}

try {
  const { base } = await serve(port, api);
  console.log(`\n  Gold Shorts is running at ${remote ? `https://${remote}` : base}\n  Ctrl+C to stop\n`);
  if (!process.env.NO_OPEN) {
    const opener = { darwin: 'open', win32: 'explorer' }[process.platform] ?? 'xdg-open';
    spawn(opener, [base], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=4700 npm start` : e.message);
  process.exit(1);
}
