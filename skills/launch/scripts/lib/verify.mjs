// Runs the demo again and asks whether the film is still true.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { refilm, readDemo } from './shoot.mjs';
import { claims } from './claims.mjs';
import { similarity } from './check.mjs';
import { broken, loadTake } from './takes.mjs';
import { rowText } from './terminal.mjs';
import { round, Stop, toRegex } from './util.mjs';

const VOLATILE = [
  [/\b\d+(?:\.\d+)?\s?(?:ms|µs|s|sec|seconds|min)\b/g, '<time>'],
  [/\b\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z?)?\b|\b\d\d:\d\d:\d\d\b/g, '<date>'],
  [/\/\S*launch-set-[^/\s]+/g, '<folder>'],
];

export async function verify(ws, { say } = {}) {
  const damage = broken(ws);
  if (damage.length) throw new Stop(`a take is not what was filmed: ${damage.join('; ')}`);
  const demo = readDemo(ws);
  const scratch = mkdtempSync(join(tmpdir(), 'launch-verify-'));
  try {
    const pairs = await refilm(ws, scratch, { say });
    const takes = pairs.map(([id, old, now]) => {
      if (!old) return { id, status: 'new' };
      const { gone, came } = differences(old, now, demo.volatile);
      const look = old.still && now.still ? round(similarity(join(old.dir, old.still), join(now.dir, now.still)), 4) : null;
      return { id, status: gone.length || came.length ? 'changed' : look !== null && look < 0.97 ? 'looks different' : 'same', gone, came, look };
    });
    const fresh = Object.fromEntries(pairs.map(([id, , now]) => [id, now]));
    const rows = await claims(ws, async (id) => fresh[id] ?? loadTake(ws, id));
    for (const r of rows) if (r.take && !fresh[r.take]) r.unchecked = 'supplied footage cannot be run again';
    const lies = rows.filter((r) => ['false', 'pending', 'unproved'].includes(r.status));
    return { verdict: lies.length ? 'stale' : takes.some((t) => t.status !== 'same') ? 'drifted' : 'true', takes, claims: rows, lies };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

/** Lines only one of two takes has. Times, dates and temporary folders do not count. */
export function differences(old, now, volatile = []) {
  const extra = volatile.map((v) => [new RegExp(toRegex(v).source, 'g'), '<varies>']);
  const calm = (l) => [...extra, ...VOLATILE].reduce((s, [re, to]) => s.replace(re, to), l).trimEnd();
  // Half-typed lines depend on the typing rhythm, not on the project: compare finished screens.
  const done = (t) => (t.screen ? finished(t) : t.lines).map((l) => [calm(l), l]);
  const a = done(old), b = done(now), only = (x, y) => x.filter(([c]) => !y.some(([d]) => c === d)).map(([, l]) => l.trimEnd());
  return { gone: only(a, b), came: only(b, a) };
}

function finished(take) {
  const { screen } = take, rows = Array.from({ length: screen.rows }, () => ''), out = [];
  let previous = '';
  const push = () => { for (const l of rows) if (l.trim() && !out.includes(l)) out.push(l); };
  for (const [i, f] of screen.frames.entries()) {
    for (const [y, r] of Object.entries(f.rows)) rows[y] = rowText(r);
    const next = screen.frames[i + 1];
    if (!next || next.cursor[1] !== f.cursor[1]) { const now = rows.join('\n'); if (now !== previous) push(); previous = now; }
  }
  return out;
}
