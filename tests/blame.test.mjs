// Which commit made a line false. Real git histories, real runs. Needs python3 and bash; the film test needs everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, launch, temp } from './helpers.mjs';
import { counterpart, narrow, picture } from '../skills/launch/scripts/lib/blame.mjs';

const git = (dir, ...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const put = (dir, f, s) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), typeof s === 'string' ? s : JSON.stringify(s)); };
const says = (n, note = '') => `echo "found ${n} files" # ${note}\n`;

/** A one-line tool with a one-line film, sealed at the first commit. `versions` are its later contents. */
async function tool(t, versions, sub = '') {
  const top = temp(t), dir = join(top, sub);
  put(dir, 'launch/demo.json', { repo: '..', takes: { go: { kind: 'terminal', cols: 60, rows: 8, steps: [{ run: 'bash tool.sh' }, { wait: 0.2 }] } } });
  put(dir, 'launch/film.json', { title: 't', length: { wide: [1, 9] }, look: {}, scenes: [{ id: 'a', duration: 2, shot: { take: 'go' }, text: [{ text: 'Finds three files.', proof: { take: 'go', match: 'found 3 files' } }, { text: 'It runs.', voice: true }] }] });
  put(dir, 'tool.sh', says(3));
  git(top, 'init', '-q', '-b', 'main');
  const shot = await launch(dir, 'shoot', '--yes');
  assert.equal(shot.code, 0, shot.out);
  git(top, 'add', '-A'); git(top, 'commit', '-q', '-m', 'film it');
  versions.forEach((v, i) => { put(dir, 'tool.sh', v); git(top, 'add', '-A'); git(top, 'commit', '-q', '-m', `change ${i + 1}`); });
  return { dir, top };
}
const ask = async (dir, ...a) => { const r = await launch(dir, 'blame', '--json', ...a); assert.equal(r.code, 0, r.out); return JSON.parse(r.out).lines; };

test('narrow: finds every possible culprit, steps over versions that cannot be judged', async () => {
  for (let n = 2; n < 24; n++) for (let bad = 1; bad < n; bad++) {
    let asked = 0;
    const r = await narrow(0, n - 1, true, async (i) => { asked++; return i < bad; });
    assert.deepEqual([r.lo, r.hi], [bad - 1, bad]);
    assert.ok(asked <= Math.ceil(Math.log2(n)), `${asked} runs for ${n} versions`);
    // One dead version right before the culprit: it can only be named together with it.
    if (bad > 1) { const s = await narrow(0, n - 1, true, async (i) => (i === bad - 1 ? null : i < bad)); assert.deepEqual([s.lo, s.hi, s.skipped], [bad - 2, bad, [bad - 1]]); }
  }
});

test('picture: code before prose, says what it leaves out, never shows a key', () => {
  const key = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0'.repeat(2).slice(0, 36);
  const p = picture([{ file: 'README.md', lines: ['+words'] }, { file: 'src/a.js', lines: Array.from({ length: 9 }, (_, i) => `+line ${i}`) }]);
  assert.equal(p[0].file, 'src/a.js'); assert.equal(p[0].lines.length, 7); assert.equal(p[0].more, 2);
  const same = 'x'.repeat(90), [a, b] = picture([{ file: 'a.js', lines: [`-${same}free`, `+${same}4.99`] }])[0].lines;
  assert.match(a, /^-…x{20}free$/); assert.match(b, /^\+…x{20}4\.99$/);
  const s = picture([{ file: 'conf.js', lines: [`+token = "${key}"`] }]);
  assert.ok(!JSON.stringify(s).includes(key));
  assert.equal(counterpart('Night Market does not fit: it peaks at 02', ['wrote x.html', 'Saltings does not fit: it peaks at 17']), 'Saltings does not fit: it peaks at 17');
});

test('blame: names the commit, steps over a broken one, leaves the checkout alone', { timeout: 120_000 }, async (t) => {
  const { dir } = await tool(t, [says(3, 'a'), 'exit 1\n', says(3, 'b'), says(4, 'c'), says(4, 'd'), says(4, 'e')]);
  writeFileSync(join(dir, 'notes.txt'), 'mine, not committed');
  const before = [git(dir, 'status', '--porcelain'), git(dir, 'rev-parse', 'HEAD'), git(dir, 'count-objects')];
  const [r] = await ask(dir);
  assert.equal(r.after.subject, 'change 4'); assert.equal(r.before.subject, 'change 3');
  assert.deepEqual(r.files.map((f) => f.file), ['tool.sh']);
  assert.deepEqual([git(dir, 'status', '--porcelain'), git(dir, 'rev-parse', 'HEAD'), git(dir, 'count-objects')], before);
});

test('blame: a range when the culprit cannot be told apart from a broken version', { timeout: 120_000 }, async (t) => {
  const { dir } = await tool(t, [says(3, 'a'), 'exit 1\n', says(4, 'b')]);
  const [r] = await ask(dir);
  assert.equal(r.after.subject, 'change 3');
  assert.deepEqual(r.unsure.map((u) => u.subject), ['change 2']);
});

test('blame: uncommitted changes, and a project in a folder of a bigger repository', { timeout: 120_000 }, async (t) => {
  const { dir, top } = await tool(t, [says(3, 'a')], 'packages/tool');
  assert.deepEqual(await ask(dir), []);
  put(dir, 'tool.sh', says(9));
  const [r] = await ask(dir);
  assert.ok(r.uncommitted); assert.equal(r.before.subject, 'change 1'); assert.deepEqual(r.files.map((f) => f.file), ['tool.sh']);
  put(top, 'other.txt', 'x'); git(top, 'add', '-A'); git(top, 'commit', '-q', '-m', 'nine');
  assert.equal((await ask(dir))[0].after.subject, 'nine');
});

test('blame: the demo stopped working, and the day a line became true', { timeout: 120_000 }, async (t) => {
  const { dir } = await tool(t, [says(2), says(2, 'x'), says(3, 'back'), says(3, 'y')]);
  const [when] = await ask(dir, 'three files');
  // The oldest version agrees, so there is no "before" to name. Launch says so and does not guess.
  assert.equal(when.true, true); assert.equal(when.found, false); assert.match(when.why, /already held/);
  put(dir, 'tool.sh', 'exit 3\n'); git(dir, 'commit', '-qam', 'boom');
  const [dead] = await ask(dir);
  assert.equal(dead.after.subject, 'boom'); assert.equal(dead.runs, false);
  const none = await launch(dir, 'blame', 'no such words');
  assert.equal(none.code, 1); assert.match(none.out, /Finds three files/);
});

test('blame --film: before and after, proved by the takes it shows', { timeout: 240_000 }, async (t) => {
  const { dir } = await tool(t, [says(3, 'a'), says(4, 'b'), says(4, 'c')]);
  const film = JSON.parse(readFileSync(join(dir, 'launch/film.json'), 'utf8'));
  film.scenes[0].text.push({ text: 'Three, always.', proof: { take: 'go', match: 'found 3' } });
  put(dir, 'launch/film.json', film);
  const r = await launch(dir, 'blame', '--film', '--draft');
  assert.equal(r.code, 0, r.out);
  const hash = /false since ([0-9a-f]+) {2}change 2/.exec(r.out)[1], at = join(dir, 'launch/blame', hash);
  assert.match(readFileSync(at + '.md', 'utf8'), /Finds three files/); assert.match(readFileSync(at + '-2.md', 'utf8'), /Three, always/);
  for (const e of ['.mp4', '.webp']) assert.ok(statSync(at + e).size > 10_000);
  assert.ok(statSync(at + '.webp').size < 5_000_000);
  assert.match(readFileSync(at + '.md', 'utf8'), /- found 3 files[\s\S]*\+ found 4 files/);
  const check = await launch(dir, 'check', '--dir', at);
  assert.equal(check.code, 0, check.out); assert.match(check.out, /2 proved, 0 seen/);
  assert.ok(existsSync(join(at, 'film.json')));
});

test('the example history: a tidy-up commit that changes the answer', { timeout: 240_000 }, async (t) => {
  const dir = join(temp(t), 'h'), made = spawnSync(process.execPath, [join(ROOT, 'examples/blame/make-history.mjs'), dir], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const [r] = await ask(dir);
  assert.equal(r.after.subject, 'Compare peaks instead of every hour, it is faster');
});
