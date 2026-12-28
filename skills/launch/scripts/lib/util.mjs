import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const VERSION = JSON.parse(readFileSync(join(SKILL, 'package.json'), 'utf8')).version;

/** An error the person can act on: printed without a stack. */
export class Stop extends Error {
  constructor(message, fix, code = 1) { super(message); this.fix = fix; this.code = code; }
}

export const sha = (data) => createHash('sha256').update(data).digest('hex');
export const shaFile = (path) => sha(readFileSync(path));
export const readJson = (path) => {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { throw new Stop(`${path} is missing`, 'Run `launch new <repo>` first, or check the path.'); }
  try { return JSON.parse(text); } catch (e) { throw new Stop(`${path} is not valid JSON: ${e.message}`); }
};
export const writeJson = (path, value) => write(path, JSON.stringify(value, null, 2) + '\n');
export const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
export const round = (n, d = 3) => Number(n.toFixed(d));
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const jsonForScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

const SKIP = new Set(['node_modules', '.git', '.hyperframes', 'dist', 'build', 'target', '.venv', 'venv', '__pycache__', '.next']);
export function walk(root, { skip = SKIP, max = 20000 } = {}) {
  const out = [];
  const visit = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (out.length >= max) return;
      const path = join(dir, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name)) visit(path); } else if (e.isFile()) out.push(relative(root, path).split(sep).join('/'));
    }
  };
  visit(root);
  return out;
}

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, ...opts });
  if (r.error) throw new Stop(`could not start ${cmd}: ${r.error.message}`, `Install ${cmd} and make sure it is on PATH.`);
  return r;
}
export function must(cmd, args, opts) {
  const r = run(cmd, args, opts);
  if (r.status !== 0) throw new Stop(`${cmd} failed (exit ${r.status}): ${(r.stderr || r.stdout || '').trim().split('\n').slice(-6).join('\n')}`);
  return r.stdout;
}
export const ffmpeg = (args) => must('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]);

export function probe(path) {
  const j = JSON.parse(must('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,codec_name,nb_frames:format=duration,size', '-of', 'json', path]));
  const s = j.streams?.[0];
  if (!s) throw new Stop(`${path} has no picture in it`);
  const [a, b] = (s.avg_frame_rate || '0/1').split('/').map(Number);
  return { width: s.width, height: s.height, fps: b ? a / b : 0, codec: s.codec_name, duration: Number(j.format.duration || 0), bytes: Number(j.format.size || 0) };
}

export function findChrome() {
  const env = [process.env.LAUNCH_CHROME, process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_PATH].filter(Boolean);
  const known = [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  return [...env, ...known].find((p) => existsSync(p));
}

export async function openBrowser({ width, height, scale = 1, offline = false, film = false }) {
  const { default: puppeteer } = await import('puppeteer-core').catch(() => { throw new Stop('the runtime is not installed', 'Run `node scripts/launch.mjs setup` from the skill folder.'); });
  const executablePath = findChrome();
  if (!executablePath) throw new Stop('no Chrome or Chromium found', 'Install Chrome, or set LAUNCH_CHROME to its path.');
  const args = ['--hide-scrollbars', '--force-color-profile=srgb', '--disable-background-networking', '--no-first-run'];
  if (process.getuid?.() === 0) args.push('--no-sandbox'); // Chrome refuses its own sandbox as root
  if (offline) args.push('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
  // Chrome's screencast ignores an emulated pixel ratio, so filming needs a real one.
  if (film) args.push(`--force-device-scale-factor=${scale}`, `--window-size=${width},${height}`);
  return puppeteer.launch({ executablePath, headless: 'shell', args, defaultViewport: { width, height, deviceScaleFactor: film ? 0 : scale } });
}

export function hyperframesBin() {
  const p = join(SKILL, 'node_modules/hyperframes/bin/hyperframes.mjs');
  if (!existsSync(p)) throw new Stop('HyperFrames is not installed', 'Run `node scripts/launch.mjs setup` from the skill folder.');
  return p;
}
export const hyperframesVersion = () => readJson(join(SKILL, 'package.json')).dependencies.hyperframes;

/** Runs the pinned HyperFrames. Its usage reporting stays off: a repo's name is not ours to send. */
export function hyperframes(args, { cwd, onLine } = {}) {
  const chrome = process.env.LAUNCH_CHROME; // otherwise HyperFrames picks: its own headless build renders about three times faster
  return new Promise((ok) => {
    const child = spawn(process.execPath, [hyperframesBin(), ...args], { cwd, env: { ...process.env, ...(chrome ? { PUPPETEER_EXECUTABLE_PATH: chrome } : {}), HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' } });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; onLine?.(String(d)); });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (status) => ok({ status, out, err }));
  });
}

/** Static file server on localhost for a folder; nothing outside the folder is served. */
export async function serve(root) {
  const { createServer } = await import('node:http');
  const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', woff2: 'font/woff2' };
  const base = resolve(root);
  const server = createServer((req, res) => {
    const path = resolve(base, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if ((path !== base && !path.startsWith(base + sep)) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404).end(); return; }
    const body = readFileSync(path);
    const head = { 'content-type': types[path.split('.').pop()] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const from = Number(range[1]), to = range[2] ? Number(range[2]) : body.length - 1;
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1));
    } else res.writeHead(200, head).end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** "/a.*b/i" is a pattern; anything else is matched literally. */
export function toRegex(s) {
  const m = /^\/(.+)\/([imsu]*)$/s.exec(s);
  return m ? new RegExp(m[1], m[2]) : new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}
