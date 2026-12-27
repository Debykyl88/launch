// Takes are sealed when made. The ledger holds the hash of every file, and everything downstream checks it.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { ffmpeg, probe, readJson, round, sha, shaFile, Stop, writeJson } from './util.mjs';
import { findRegion, screens, transcript } from './terminal.mjs';

export const takesDir = (ws) => join(ws, 'takes');
const ledgerPath = (ws) => join(takesDir(ws), 'ledger.json');
export const ledger = (ws) => (existsSync(ledgerPath(ws)) ? readJson(ledgerPath(ws)) : {});

export function seal(ws, id) {
  const dir = join(takesDir(ws), id);
  const files = Object.fromEntries(readdirSync(dir).sort().map((f) => [f, shaFile(join(dir, f))]));
  const book = ledger(ws);
  book[id] = { sealed: new Date().toISOString(), files };
  writeJson(ledgerPath(ws), book);
}

export function broken(ws) {
  const bad = [];
  for (const [id, { files }] of Object.entries(ledger(ws))) {
    for (const [f, hash] of Object.entries(files)) {
      const p = join(takesDir(ws), id, f);
      if (!existsSync(p)) bad.push(`${id}/${f} is gone`);
      else if (shaFile(p) !== hash) bad.push(`${id}/${f} was changed after it was filmed`);
    }
  }
  return bad;
}
/** One short fingerprint for all takes: equal before and after an edit means nothing was refilmed. */
export const takesPrint = (ws) => sha(JSON.stringify(Object.entries(ledger(ws)).sort().map(([k, v]) => [k, v.files]))).slice(0, 12);

/** Moves a take aside instead of deleting it. */
export function setAside(ws, id) {
  const from = join(takesDir(ws), id);
  if (!existsSync(from)) return;
  let n = 1;
  while (existsSync(join(takesDir(ws), '_outtakes', `${id}-${n}`))) n++;
  mkdirSync(join(takesDir(ws), '_outtakes'), { recursive: true });
  renameSync(from, join(takesDir(ws), '_outtakes', `${id}-${n}`));
  const book = ledger(ws);
  delete book[id];
  writeJson(ledgerPath(ws), book);
}

export async function loadTake(ws, id) {
  const dir = join(takesDir(ws), id);
  if (!existsSync(join(dir, 'take.json'))) return null;
  const meta = readJson(join(dir, 'take.json'));
  const take = { id, dir, meta, kind: meta.kind, marks: {}, regions: {}, pointer: [] };
  if (meta.kind === 'terminal') {
    const s = await screens(join(dir, 'session.cast'));
    return { ...take, screen: s, size: s.size, duration: s.duration, marks: s.marks, lines: transcript(s) };
  }
  if (meta.kind === 'page') {
    const p = readJson(join(dir, 'page.json'));
    return { ...take, size: p.size, duration: p.duration, marks: { ...p.marks, end: p.duration }, regions: p.regions, pointer: p.pointer, lines: [...new Set(p.texts.flatMap((x) => x.text))], file: 'footage.mp4', still: 'end.png' };
  }
  return { ...take, size: meta.size, duration: meta.duration, marks: { end: meta.duration }, lines: [], file: meta.file };
}

/** Where a region sits in the take at a moment, in the take's own pixels. */
export function regionAt(take, on, t) {
  if (Array.isArray(on)) return on;
  if (on === 'screen') return [0, 0, ...take.size];
  if (take.screen) {
    const here = findRegion(take.screen, on, t);
    if (here) return here;
    const later = take.screen.frames.find((f) => f.t > t && findRegion(take.screen, on, f.t));
    if (later) return findRegion(take.screen, on, later.t);
  } else {
    const seen = take.regions[on] ?? take.meta.regions?.[on];
    if (Array.isArray(seen) && typeof seen[0] === 'number') return seen;
    if (seen?.length) return (seen.findLast((s) => s.t <= t + 0.05) ?? seen[0]).box;
  }
  const names = take.screen ? '"screen", "output" or a pattern that is on screen' : ['screen', ...Object.keys({ ...take.regions, ...take.meta.regions })].join(', ');
  throw new Stop(`take "${take.id}" never shows ${JSON.stringify(on)}`, `Use one of: ${names}, or a box [x, y, width, height].`);
}

export async function importTake(ws, id, file, { from = 'you', note = '', licence = '' } = {}) {
  if (!existsSync(file)) throw new Stop(`${file} is missing`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Stop(`"${id}" is not a usable take name`, 'Use lowercase letters, digits and dashes.');
  const dir = join(takesDir(ws), id);
  if (existsSync(dir)) throw new Stop(`take "${id}" exists`, `Pass --retake to move the old one to takes/_outtakes.`);
  const ext = extname(file).toLowerCase();
  const kinds = { '.cast': 'terminal', '.mp4': 'video', '.mov': 'video', '.webm': 'video', '.mkv': 'video', '.gif': 'video', '.png': 'still', '.jpg': 'still', '.jpeg': 'still', '.webp': 'still' };
  const kind = kinds[ext];
  if (!kind) throw new Stop(`${ext} files are not supported`, `Bring one of: ${Object.keys(kinds).join(' ')}`);
  mkdirSync(dir, { recursive: true });
  const original = 'original' + ext;
  copyFileSync(file, join(dir, original));
  const meta = { kind, source: 'supplied', by: from, note, licence, filmed: null, original: basename(file) };
  if (kind === 'terminal') copyFileSync(file, join(dir, 'session.cast'));
  if (kind === 'still') { const p = probe(file); Object.assign(meta, { file: original, size: [p.width, p.height], duration: 0 }); }
  if (kind === 'video') {
    const p = probe(file);
    ffmpeg(['-i', file, '-an', '-map_metadata', '-1', '-vf', 'fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '14', '-g', '30', '-movflags', '+faststart', join(dir, 'footage.mp4')]);
    const q = probe(join(dir, 'footage.mp4'));
    Object.assign(meta, { file: 'footage.mp4', size: [p.width, p.height], duration: round(q.duration) });
  }
  writeJson(join(dir, 'take.json'), meta);
  seal(ws, id);
  return meta;
}
