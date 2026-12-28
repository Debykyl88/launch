// Every sentence points at the output that proves it, so git can say which commit made a sentence false.
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { similarity } from './check.mjs';
import { claims } from './claims.mjs';
import { findSecrets } from './secrets.mjs';
import { readDemo, refilm } from './shoot.mjs';
import { loadTake, seal, takesDir } from './takes.mjs';
import { findRegion } from './terminal.mjs';
import { differences } from './verify.mjs';
import { esc, readJson, round, run, Stop, toRegex, write, writeJson } from './util.mjs';

/** Between two ends that differ, finds two neighbours that differ. `ask(i)` is true, false, or null when that one cannot be judged. */
export async function narrow(lo, hi, was, ask) {
  const skipped = new Set();
  for (;;) {
    const open = [];
    for (let i = lo + 1; i < hi; i++) if (!skipped.has(i)) open.push(i);
    if (!open.length) return { lo, hi, skipped: [...skipped].filter((i) => i > lo && i < hi).sort((a, b) => a - b) };
    const mid = open[open.length >> 1], v = await ask(mid);
    if (v === null) skipped.add(mid); else if (v === was) lo = mid; else hi = mid;
  }
}

function history(ws) {
  const repo = resolve(ws, readDemo(ws).repo ?? '..');
  const git = (args, opts) => run('git', ['-C', repo, ...args], opts);
  const read = (...args) => { const r = git(args); return r.status === 0 ? r.stdout.trim() : null; };
  const top = read('rev-parse', '--show-toplevel');
  if (!top || !read('rev-parse', '--verify', '-q', 'HEAD')) throw new Stop('blame needs a git repository with commits');
  const prefix = read('rev-parse', '--show-prefix') ?? '';
  const mine = relative(repo, ws);
  const paths = ['--', '.', ...(mine && !mine.startsWith('..') ? [`:(exclude)${mine}`] : [])];
  return {
    repo, paths, read,
    shallow: read('rev-parse', '--is-shallow-repository') === 'true',
    dirty: Boolean(read('status', '--porcelain', ...paths)),
    // A merge counts as one step: the branch as it landed.
    commits: (read('rev-list', '--first-parent', '--reverse', 'HEAD', ...paths) ?? '').split('\n').filter(Boolean),
    /** The project as it was, in a folder of its own. Your checkout, index and stash are not touched. */
    checkout(commit, dir) {
      mkdirSync(dir, { recursive: true });
      const env = { ...process.env, GIT_INDEX_FILE: join(dir, '.launch-index') };
      for (const args of [['read-tree', `${commit}:${prefix}`], ['checkout-index', '-a', '-q', `--prefix=${dir}/`]]) {
        const r = run('git', ['-C', top, ...args], { env });
        if (r.status !== 0) return false; // the project was not in this folder yet
      }
      rmSync(env.GIT_INDEX_FILE, { force: true });
      // So that "what git tracks" means the same in the copy.
      return run('git', ['-C', dir, 'init', '-q']).status === 0 && run('git', ['-C', dir, 'add', '-A', '-f']).status === 0;
    },
    facts(commit) {
      const [hash, date, subject] = read('show', '-s', '--format=%h%x00%cs%x00%s', commit).split('\0');
      return { commit, hash, date, subject };
    },
    diff(from, to) {
      const r = git(['diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '-U0', from, ...(to ? [to] : []), ...paths]);
      const files = [];
      for (const l of r.stdout.split('\n')) {
        if (l.startsWith('diff --git')) files.push({ file: '', lines: [] });
        else if (l.startsWith('+++ ') || (l.startsWith('--- ') && !files.at(-1)?.lines.length)) { const f = l.slice(4).replace(/^[ab]\//, ''); if (f !== '/dev/null') files.at(-1).file = f.slice(prefix && f.startsWith(prefix) ? prefix.length : 0); }
        else if (/^[+-]/.test(l) && files.length) files.at(-1).lines.push(l);
      }
      return files;
    },
  };
}

const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export async function blame(ws, { words, since, say = () => {} } = {}) {
  const h = history(ws), demo = readDemo(ws);
  const all = await claims(ws);
  let lines = all.filter((r) => r.match && ['terminal', 'page'].includes(demo.takes[r.take]?.kind));
  if (words) {
    const hit = all.filter((r) => plain(r.text).includes(plain(words)));
    if (!hit.length) throw new Stop(`no line of the film says "${words}"`, `Its lines: ${all.map((r) => `"${r.text}"`).join(', ')}`);
    lines = lines.filter((r) => hit.includes(r));
    if (!lines.length) throw new Stop(`"${hit[0].text}" is not tied to output Launch can read`, 'Blame needs a line whose proof has a "match" in a filmed take.');
  }
  if (!lines.length) throw new Stop('no line of this film is tied to output Launch can read', 'Give a line "proof": { "take": …, "match": … }.');

  const root = mkdtempSync(join(tmpdir(), 'launch-blame-')), seen = new Map(), only = [...new Set(lines.map((r) => r.take))];
  let tried = 0;
  /** Runs the demo on one version. null: it does not run there. */
  const look = async (commit) => {
    const key = commit ?? 'now';
    if (seen.has(key)) return seen.get(key);
    const dir = join(root, `try-${tried++}`), src = join(dir, 'src');
    let out = null;
    try {
      if (commit) say(`trying   ${h.facts(commit).hash}  ${h.facts(commit).subject}`); else say('trying   the project as it is now');
      if (!commit || h.checkout(commit, src)) {
        const pairs = await refilm(ws, join(dir, 'set'), { repo: commit ? src : undefined, only, fast: true, rev: { commit, dirty: false } });
        out = Object.fromEntries(pairs.map(([id, , now]) => [id, now.lines]));
      }
    } catch (e) { if (!e.diagnosis) throw e; out = null; } finally { rmSync(dir, { recursive: true, force: true }); }
    seen.set(key, out);
    return out;
  };
  const holds = (out, r) => (out ? out[r.take].some((l) => toRegex(r.match).test(l)) : null);

  try {
    const now = await look(null), results = [];
    for (const r of lines) {
      const today = holds(now, r) ?? false;
      if (today && !words) continue;
      // Where the demo does not run today, "does not run" is the fault being looked for. Elsewhere it says nothing.
      const judge = async (i) => { const v = holds(await look(h.commits[i]), r); return v === null && (!now || today) ? false : v; };
      const row = { text: r.text, scene: r.scene, take: r.take, match: r.match, true: today, runs: Boolean(now) };
      results.push(row);
      const last = h.commits.length - 1;
      if (h.dirty && (await judge(last)) === !today) { Object.assign(row, { found: true, uncommitted: true, before: h.facts(h.commits[last]), files: h.diff(h.commits[last]) }); continue; }
      let old = -1;
      if (today) old = (await judge(0)) === false ? 0 : -1;
      else {
        const start = since ? h.read('rev-parse', '--verify', '-q', `${since}^{commit}`) : h.read('log', '-1', '--format=%H', '--', relative(h.repo, join(takesDir(ws), 'ledger.json')));
        if (since && !start) throw new Stop(`git does not know "${since}"`);
        // The last commit of the project at or before the one that sealed the film.
        const known = start && h.read('rev-list', '--first-parent', '-1', start, ...h.paths), guess = h.commits.indexOf(known);
        const steps = [...(guess >= 0 ? [guess] : []), ...(since ? [] : Array.from({ length: 32 }, (_, k) => last - 2 ** k).filter((i) => i > 0)), ...(since ? [] : [0])];
        for (const i of steps) if ((await judge(i)) === true) { old = i; break; }
      }
      if (old < 0) { Object.assign(row, { found: false, why: today ? `it already held in ${h.facts(h.commits[0]).hash}, the first commit` : `no commit was found where it held${h.shallow ? ', and this clone does not have the whole history' : ''}` }); continue; }
      const n = await narrow(old, h.commits.length, !today, (i) => judge(i));
      if (n.hi === h.commits.length) { Object.assign(row, { found: false, why: 'the last commit agrees with every one before it: run it again, the output may not be the same twice' }); continue; }
      Object.assign(row, { found: true, before: h.facts(h.commits[n.lo]), after: h.facts(h.commits[n.hi]), unsure: n.skipped.map((i) => h.facts(h.commits[i])), files: h.diff(h.commits[n.lo], h.commits[n.hi]) });
    }
    return { lines: results, tried: seen.size, commits: h.commits.length, shallow: h.shallow };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

/** Films the demo on both sides of a commit, for real and at full length, and writes the short film that shows it. */
export async function blameFilm(ws, row, { say = () => {}, as } = {}) {
  if (!row.found || row.true) throw new Stop('there is no broken line to film');
  if (!row.runs) throw new Stop('the demo does not run today, so there is no "after" to film', 'The commit above is still the answer.');
  const h = history(ws), name = as ?? row.after?.hash ?? 'uncommitted', dir = join(ws, 'blame', name);
  // A page made by the same demo often shows the damage better than the words do.
  let view = readDemo(ws).takes[row.take].kind === 'terminal' ? Object.entries(readDemo(ws).takes).filter(([, t]) => t.kind === 'page').at(-1)?.[0] : null;
  const root = mkdtempSync(join(tmpdir(), 'launch-blame-'));
  rmSync(dir, { recursive: true, force: true }); mkdirSync(takesDir(dir), { recursive: true });
  try {
    for (const [side, commit] of [['before', row.before.commit], ['after', row.after?.commit ?? null]]) {
      const src = join(root, side, 'src');
      say(`filming  ${side}  ${commit ? h.facts(commit).hash : 'your uncommitted changes'}`);
      if (commit && !h.checkout(commit, src)) throw new Stop(`git could not write out ${commit}`);
      const film = async (n, only) => { const set = join(root, side, `set${n}`); await refilm(ws, set, { repo: commit ? src : undefined, only, rev: { commit, dirty: !commit } }); return set; };
      const keep = (set, id, as) => { cpSync(join(takesDir(set), id), join(takesDir(dir), as), { recursive: true }); seal(dir, as); };
      let set;
      try { set = await film(1, view ? [row.take, view] : [row.take]); } catch (e) { if (!e.diagnosis || !view) throw e; view = null; set = await film(2, [row.take]); }
      keep(set, row.take, side);
      if (view) keep(set, view, `${side}-view`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  const before = await loadTake(dir, 'before'), after = await loadTake(dir, 'after');
  const { gone, came } = differences(before, after, readDemo(ws).volatile);
  Object.assign(row, { gone, came });
  const files = picture(row.files);
  const still = (side) => join(takesDir(dir), `${side}-view`, 'end.png');
  const seen = Boolean(view) && existsSync(still('before')) && existsSync(still('after')) && similarity(still('before'), still('after')) < 0.995; // one ridge in another colour is a small part of a picture, and the whole point of it
  writeJson(join(dir, 'demo.json'), { repo: relative(dir, h.repo), takes: Object.fromEntries(['before', 'after', ...(seen ? ['before-view', 'after-view'] : [])].map((id) => [id, { kind: 'supplied' }])) });
  write(join(dir, '.gitignore'), 'cut/\nout/.*\nout/sheet-*\nout/work-*\n');
  write(join(dir, 'scenes/commit.html'), card(row, files));
  write(join(dir, 'scenes/line.html'), STRIKE);
  writeJson(join(dir, 'film.json'), script(ws, dir, row, { before, after, seen, length: seen ? readJson(join(takesDir(dir), 'after-view/take.json')).duration : 0 }));
  return { dir, name };
}

/** The changed lines worth a place on screen: code before prose, and nothing that looks like a key. */
export function picture(files, max = 7) {
  const rank = (f) => (/\.(?:md|txt|rst|lock|svg|snap)$|lock\.json$|(?:^|\/)(?:test|tests|__tests__)\//i.test(f.file) ? 1 : 0);
  const out = [];
  let room = max;
  for (const f of [...files].sort((a, b) => rank(a) - rank(b))) {
    const lines = f.lines.filter((l) => l.slice(1).trim()).slice(0, room).map((l, _, all) => {
      if (l.length < 80) return l;
      // Two long lines that begin alike: start just before the place where they part.
      const shared = Math.max(0, ...all.filter((m) => m[0] !== l[0]).map((m) => { let n = 1; while (n < l.length && l[n] === m[n]) n++; return n; }));
      return shared > 40 ? `${l[0]}…${l.slice(shared - 20)}` : l;
    });
    if (!lines.length || room < 2) continue;
    out.push(findSecrets(f.lines.join('\n')).length ? { file: f.file, lines: [' (not shown: it looks like it holds a key)'] } : { file: f.file, lines, more: f.lines.length - lines.length });
    room -= lines.length + 1;
  }
  return out;
}

const LEFT = 96, W = 1920;
const fit = (text, lines, max) => Math.floor(Math.min(max, ((W - 2 * LEFT) * lines) / (Math.max(8, text.length) * 0.6)));

const STRIKE = `<script>Launch.custom['line'] = (t, root, { at }) => {
  const lines = [...root.querySelectorAll('.lt')[0].querySelectorAll('.li')];
  lines.forEach((l, i) => { l.style.display = 'inline'; l.style.background = 'linear-gradient(var(--mark), var(--mark)) no-repeat 0 58% / ' + at(t, 1.15 + i * 0.16, 0.3, 'inOut') * 100 + '% .09em'; });
};</script>`;

function card(row, files) {
  const cut = (l) => { const s = `${l[0]} ${l.slice(1)}`.replace(/\t/g, '  '); return esc(s.length > 84 ? s.slice(0, 83) + '…' : s).replace(/\*/g, '&#42;'); };
  const rows = files.flatMap((f) => [`<p class="f">${esc(f.file)}</p>`, ...f.lines.map((l) => `<p class="${l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : ''}">${cut(l)}</p>`)]);
  const left = files.reduce((n, f) => n + (f.more ?? 0), 0);
  return `<div class="bc">${rows.join('')}${left ? `<p class="f">and ${left} more changed line${left > 1 ? 's' : ''}</p>` : ''}</div>
<style>
.bc{position:absolute;left:${LEFT}px;right:${LEFT}px;top:46%;font:400 34px/1.55 "Commit Mono",monospace;letter-spacing:0;font-variant-ligatures:none}
.bc p{margin:0;padding:0 .5em;white-space:pre;overflow:hidden}.bc .f{font-size:.82em;margin:.35em 0 .15em;padding:0}
.bc .d{background:rgba(229,83,75,.28)}.bc .a{background:rgba(87,171,90,.3)}
</style>
<script>Launch.custom['commit'] = (t, root, { at }) => { [...root.querySelectorAll('.bc p')].forEach((p, i) => { p.style.opacity = at(t, 0.3 + i * 0.06, 0.2) * (p.className === 'f' ? 0.65 : 1); }); };</script>`;
}

/** The line in the new output that took the place of the old proof: the one that shares most words with it. */
export function counterpart(old, came) {
  const bag = (l) => new Set(plain(l).split(' ')), a = bag(old ?? '');
  return came.map((l) => [l, [...bag(l)].filter((w) => a.has(w)).length]).sort((x, y) => y[1] - x[1])[0]?.[0];
}

function script(ws, dir, row, { before, after, seen, length }) {
  const film = readJson(join(ws, 'film.json')), look = structuredClone(film.look ?? {});
  for (const f of look.fonts ?? []) f.file = relative(dir, resolve(ws, f.file));
  const accent = look.accent ?? '#ffb52e', ink = look.ink ?? '#f4f6f8', ground = look.ground ?? '#101418';
  look.css = `${look.css ?? ''}.lscene{--mark:${accent}}`;
  const quote = `“${row.text}”`, since = row.after ? `Not since ${row.after.hash}.` : 'Not with the uncommitted changes.';
  const text = (body, size, top, extra = {}) => ({ text: body, size, place: 'top-left', motion: 'fade', over: 0.2, at: 0.02, width: (W - 2 * LEFT) / W, ...extra, style: `left:${extra.x ?? LEFT}px;top:${top}px` });
  const said = { voice: 'label' };
  const label = (side, x, y) => text(side === 'before' ? `Before   ${row.before.hash}` : row.after ? `After   ${row.after.hash}` : 'After   uncommitted', 46, y, { x, width: 0.4, ...said, ...(side === 'after' ? { color: accent } : {}) });
  const panel = `background:color-mix(in srgb, ${ink} 7%, ${ground})`;
  const scenes = [{ id: 'line', duration: 3, custom: 'scenes/line.html', text: [
    text(quote, fit(quote, 1.7, 196), 270, { proof: { take: 'before', match: row.match } }),
    text(since, 84, 760, { at: 1.7, color: accent, proof: { take: 'after', missing: row.match } })] }];

  if (before.screen) {
    // The same frame around both, so they can be compared; then in on the line where they part.
    const find = (take, on) => { const f = on && take.screen.frames.find((x) => findRegion(take.screen, on, x.t)); return f ? { on, t: f.t, box: findRegion(take.screen, on, f.t) } : null; };
    const literal = (l) => `/${l.trim().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/`;
    const proof = before.lines.find((l) => toRegex(row.match).test(l)), other = counterpart(proof, row.came);
    const a = find(before, proof ? literal(proof) : row.match), b = find(after, other && literal(other));
    const whole = [before, after].map((x) => findRegion(x.screen, 'output', x.duration)), most = (i) => Math.max(...whole.map((w) => w[i]));
    const speed = Math.max(1, round(Math.max(before.duration, after.duration) / 6, 2));
    const at = round(Math.max(1.4, Math.max(a?.t ?? 0, b?.t ?? 0) / speed + 0.5)), wide = Math.max(a?.box[2] ?? 0, b?.box[2] ?? 0) + 24;
    const shot = (take, y, w, hit) => ({
      take: take.id, speed, place: [LEFT / W, y, 1 - (2 * LEFT) / W, 0.355], style: panel, keep: hit ? [{ on: hit.on, from: at + 0.8 }] : false,
      camera: [{ on: [w[0], w[1], most(2), most(3)], fill: 0.84, into: [0, 0, 1, 1] },
        ...(hit ? [{ on: [hit.box[0] - 12, hit.box[1] - 14, wide, hit.box[3] + 28], at, over: 0.7, fill: 0.95, into: [0, 0, 1, 1] }] : [])],
      ...(hit ? { marks: [{ type: 'underline', on: hit.on, at: at + 0.75, over: 0.4 }] } : {}),
    });
    scenes.push({ id: 'split', duration: round(at + 3.3), shots: [shot(before, 0.115, whole[0], a), shot(after, 0.605, whole[1], b)], text: [label('before', LEFT, 56), label('after', LEFT, 586)] });
  } else {
    const w = 0.443, tall = Math.min(0.68, (w * W * after.size[1]) / after.size[0] / 1080), top = round(0.54 - tall / 2);
    const shot = (take, x) => ({ take: take.id, place: [x, top, w, round(tall)], pointer: false, keep: false, style: panel });
    scenes.push({ id: 'split', duration: round(Math.min(8, Math.max(before.duration, after.duration) + 1.5)), shots: [shot(before, 0.05), shot(after, 0.507)], text: [label('before', LEFT, Math.round(top * 1080) - 66), label('after', Math.round(0.507 * W), Math.round(top * 1080) - 66)] });
  }
  if (seen) {
    const shot = (id, x) => ({ take: id, place: [x, 0.27, 0.443, 0.443], pointer: false, keep: false });
    scenes.push({ id: 'result', duration: round(Math.min(5.5, Math.max(3.5, length + 0.8))), shots: [shot('before-view', 0.05), shot('after-view', 0.507)], text: [label('before', LEFT, 210), label('after', Math.round(0.507 * W), 210)] });
  }
  const subject = row.after ? row.after.subject : 'Uncommitted changes';
  scenes.push({ id: 'commit', duration: 4, custom: 'scenes/commit.html', text: [
    text(row.after ? `${row.after.hash}   ${row.after.date}` : 'not committed yet', 46, 90, { color: accent, ...said }),
    text(subject, fit(subject, 1.7, 112), 175, { motion: 'rise', over: 0.35, ...said })] });
  return { title: `${subject}: what it did to "${row.text}"`, promise: 'Which commit made this line false.', fps: 30, blame: true, length: { wide: [5, 24] }, vertical: false, look, scenes };
}

export function blameNote(row, video) {
  const cell = (s) => s.replace(/\|/g, '\\|'), code = (l) => '    ' + l;
  return `### “${row.text}” is not true any more

${row.after ? `Since \`${row.after.hash}\` ${cell(row.after.subject)} (${row.after.date}). The last version where it held is \`${row.before.hash}\`.` : `Because of uncommitted changes. It held in \`${row.before.hash}\`.`}
${video ? `\n<!-- In a pull request, replace the next line: drag ${video.replace('.webp', '.mp4')} here. GitHub does not load a file from your computer. -->\n![The same demo before and after the commit, side by side](${video})\n` : ''}
${row.gone?.length || row.came?.length ? `The demo printed:\n\n${[...(row.gone ?? []).slice(0, 6).map((l) => code('- ' + l)), ...(row.came ?? []).slice(0, 6).map((l) => code('+ ' + l))].join('\n')}\n` : ''}
Either the commit broke something, or the video needs a new sentence.
`;
}

export async function makeBlame(ws, row, { draft, say, as } = {}) {
  const { render, loopImage } = await import('./render.mjs');
  const { dir, name } = await blameFilm(ws, row, { say, as });
  const r = await render(dir, 'wide', { draft, say });
  const base = join(ws, 'blame', name);
  copyFileSync(r.file, `${base}.mp4`);
  loopImage(r.file, `${base}.webp`);
  write(`${base}.md`, blameNote(row, `${name}.webp`));
  return { dir, video: `${base}.mp4`, image: `${base}.webp`, note: `${base}.md`, duration: r.duration };
}
