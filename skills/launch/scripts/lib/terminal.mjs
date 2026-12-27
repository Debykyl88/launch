// Turns an asciicast into screens: what every cell showed, and when.
import { readFileSync } from 'node:fs';
import { round, Stop, toRegex } from './util.mjs';

export const CELL = { w: 12, h: 28, font: 20, pad: 24 };

export function readCast(path) {
  const [head, ...lines] = readFileSync(path, 'utf8').trim().split('\n');
  let h;
  try { h = JSON.parse(head); } catch { throw new Stop(`${path} is not an asciicast`); }
  if (![2, 3].includes(h.version)) throw new Stop(`${path}: asciicast version ${h.version} is not supported`, 'Use version 2 or 3.');
  let clock = 0;
  const events = lines.filter((l) => l && !l.startsWith('#')).map((l) => JSON.parse(l)).map(([t, k, d]) => [h.version === 3 ? (clock += t) : t, k, d]);
  return { cols: h.width ?? h.term?.cols, rows: h.height ?? h.term?.rows, events };
}

export async function screens(castPath) {
  const { default: xterm } = await import('@xterm/headless').catch(() => { throw new Stop('the runtime is not installed', 'Run `node scripts/launch.mjs setup` from the skill folder.'); });
  const { cols, rows, events } = readCast(castPath);
  const term = new xterm.Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 });
  const frames = [], marks = {};
  let before = [];
  for (const [t, kind, data] of events) {
    if (kind === 'm') { marks[data] = round(t); continue; }
    if (kind !== 'o') continue;
    await new Promise((ok) => term.write(data, ok));
    const buf = term.buffer.active;
    const now = [];
    for (let y = 0; y < rows; y++) now.push(readRow(buf.getLine(buf.baseY + y), cols));
    const changed = {};
    now.forEach((r, y) => { const s = JSON.stringify(r); if (s !== before[y]) { changed[y] = r; before[y] = s; } });
    frames.push({ t: round(t), rows: changed, cursor: [buf.cursorX, buf.cursorY] });
  }
  term.dispose();
  const duration = round(events.at(-1)?.[0] ?? 0);
  return { cols, rows, frames, marks, duration, size: [cols * CELL.w + CELL.pad * 2, rows * CELL.h + CELL.pad * 2] };
}

/** One row as runs of same-looking text: [column, text, style]. */
function readRow(line, cols) {
  if (!line) return [];
  const runs = [];
  let run = null;
  for (let x = 0; x < cols; x++) {
    const c = line.getCell(x);
    if (!c || c.getWidth() === 0) continue;
    const color = (mode, v) => (mode === 'rgb' ? '#' + v.toString(16).padStart(6, '0') : mode === 'pal' ? v : null);
    const s = {};
    const fg = color(c.isFgRGB() ? 'rgb' : c.isFgPalette() ? 'pal' : 0, c.getFgColor());
    const bg = color(c.isBgRGB() ? 'rgb' : c.isBgPalette() ? 'pal' : 0, c.getBgColor());
    if (fg !== null) s.f = fg;
    if (bg !== null) s.b = bg;
    if (c.isBold()) s.w = 1;
    if (c.isDim()) s.d = 1;
    if (c.isUnderline()) s.u = 1;
    if (c.isInverse()) s.i = 1;
    const key = JSON.stringify(s), wide = c.getWidth() > 1;
    if (run && run.key === key && !wide && !run.wide) run.text += c.getChars() || ' ';
    else { run = { x, text: c.getChars() || ' ', key, s, wide }; runs.push(run); }
  }
  while (runs.length && !runs.at(-1).text.trim() && runs.at(-1).key === '{}') runs.pop();
  if (runs.length && runs.at(-1).key === '{}') runs.at(-1).text = runs.at(-1).text.trimEnd();
  return runs.map((r) => (r.key === '{}' ? [r.x, r.text] : [r.x, r.text, r.s]));
}

export const rowText = (runs) => runs.reduce((s, [x, t]) => s.padEnd(x) + t, '');

/** The screen as text at a time. */
export function screenAt(take, t) {
  const rows = Array.from({ length: take.rows }, () => []);
  let cursor = [0, 0];
  for (const f of take.frames) {
    if (f.t > t + 1e-6) break;
    for (const [y, r] of Object.entries(f.rows)) rows[y] = r;
    cursor = f.cursor;
  }
  return { text: rows.map(rowText), cursor };
}

/** Every line that was ever on screen, once per screen state that showed it, in order. */
export function transcript(take) {
  const seen = new Set(), out = [];
  const rows = Array.from({ length: take.rows }, () => '');
  for (const f of take.frames) {
    for (const [y, r] of Object.entries(f.rows)) {
      rows[y] = rowText(r);
      if (rows[y].trim() && !seen.has(rows[y])) { seen.add(rows[y]); out.push(rows[y]); }
    }
  }
  return out;
}

/** Finds a region: "screen", "output" (all text), "last" (the last command and what it printed), or a pattern. */
export function findRegion(take, on, t) {
  const box = (x, y, w, h) => [CELL.pad + x * CELL.w, CELL.pad + y * CELL.h, w * CELL.w, h * CELL.h];
  if (on === 'screen') return [0, 0, ...take.size];
  const { text } = screenAt(take, t);
  const used = text.map((l, y) => [l, y]).filter(([l]) => l.trim());
  if (on === 'output') {
    if (!used.length) return null;
    const x = Math.min(...used.map(([l]) => l.search(/\S/))), w = Math.max(...used.map(([l]) => l.length));
    return box(x, used[0][1], w - x, used.at(-1)[1] - used[0][1] + 1);
  }
  const re = toRegex(on);
  for (const [l, y] of used) {
    const m = re.exec(l);
    if (m && m[0].length) return box(m.index, y, [...m[0]].length, 1);
  }
  return null;
}
