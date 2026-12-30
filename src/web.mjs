// The local web server and headless browser used by every command.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const PYTHON = join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.mp4': 'video/mp4',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
};

export function sendFile(req, res, file, headers = {}) {
  const type = TYPES[extname(file).toLowerCase()];
  if (!type || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  // Byte ranges let players seek.
  const { size } = statSync(file), m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const start = m ? +m[1] : 0, end = m?.[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (start > end) return void res.writeHead(size ? 416 : 200).end();
  res.writeHead(m ? 206 : 200, {
    'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...headers,
    ...(m && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
  });
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

/** Serve this folder on localhost. `api` may answer a request first by returning true. */
export function serve(port = 0, api) {
  const server = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (api && await api(req, res, pathname)) return;
      const file = normalize(join(ROOT, decodeURIComponent(pathname)));
      if (!file.startsWith(ROOT + sep)) return res.writeHead(404).end();
      sendFile(req, res, file);
    } catch (e) {
      if (!res.headersSent) res.writeHead(e.status ?? 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
  return new Promise((ok, no) => {
    server.on('error', no);
    server.listen(port, '127.0.0.1', () => ok({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

export async function launch() {
  let chromium;
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { throw new Error('Playwright is missing. Run: ./setup.sh'); }
  return chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}
