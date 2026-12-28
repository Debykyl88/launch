// The whole path on real projects. Needs Chrome, FFmpeg, python3 and the runtime (launch setup).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, appendFileSync, readdirSync } from 'node:fs';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, freshRidge, launch, project, temp } from './helpers.mjs';

const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const edit = (p, fn) => { const v = json(p); fn(v); writeFileSync(p, JSON.stringify(v)); };
/** A film short enough to render in a test: same takes, same machinery. */
const short = (ws) => edit(join(ws, 'film.json'), (f) => { f.scenes = [{ ...f.scenes[0], duration: 1.2 }, { ...f.scenes[2], duration: 1.2, shot: { take: 'chart', from: 'drawn', camera: [{ on: 'screen' }] } }]; f.length = { wide: [1, 5] }; f.scenes[0].text.at = 0; });

test('ridge: film it, change the title, render again, takes untouched, then catch it lying', { timeout: 240_000 }, async (t) => {
  const repo = freshRidge(t), ws = join(repo, 'launch');
  const shot = await launch(repo, 'shoot', '--yes');
  assert.equal(shot.code, 0, shot.out);
  const take = json(join(ws, 'takes/run/take.json'));
  assert.deepEqual(take.exitCodes, [0]);
  assert.equal(take.source, 'captured');
  assert.ok(json(join(ws, 'takes/chart/page.json')).drawnFrames > 30);

  const full = await launch(repo, 'check', '--format', 'all');
  assert.equal(full.code, 0, full.out);

  short(ws);
  const first = await launch(repo, 'render', '--draft');
  assert.equal(first.code, 0, first.out);
  const book = readFileSync(join(ws, 'takes/ledger.json'), 'utf8'), out = join(ws, 'out/launch.mp4'), a = readFileSync(out);
  edit(join(ws, 'film.json'), (f) => { f.scenes[0].text.text = 'One tram stop\nis busiest at 2 a.m.'; });
  const second = await launch(repo, 'render', '--draft');
  assert.equal(second.code, 0, second.out);
  assert.ok(!a.equals(readFileSync(out)), 'the film changed');
  assert.equal(readFileSync(join(ws, 'takes/ledger.json'), 'utf8'), book, 'the takes did not');
  assert.equal((await launch(repo, 'check')).code, 0);

  assert.match((await launch(repo, 'verify')).out, /Still true\./);
  writeFileSync(join(repo, 'trams.csv'), readFileSync(join(repo, 'trams.csv'), 'utf8').replace(/^Night Market.*\n/m, ''));
  const stale = await launch(repo, 'verify');
  assert.equal(stale.code, 1);
  assert.match(stale.out, /NOT TRUE {2}"One tram stop is busiest at 2 a\.m\."/);

  appendFileSync(join(ws, 'takes/run/session.cast'), '[9,"o","faked"]\n');
  const faked = await launch(repo, 'cut');
  assert.equal(faked.code, 1);
  assert.match(faked.out, /changed after it was filmed/);
});

test('wide and vertical come out with music and a cover; without music they stay silent', { timeout: 240_000 }, async (t) => {
  const repo = freshRidge(t), ws = join(repo, 'launch');
  cpSync(join(ROOT, 'examples/ridge/launch/takes'), join(ws, 'takes'), { recursive: true });
  short(ws);
  edit(join(ws, 'film.json'), (f) => { delete f.loop; f.music = 'drive'; });
  const streams = (f) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', join(ws, 'out', f)], { encoding: 'utf8' }).stdout.trim().split('\n');
  const r = await launch(repo, 'render', '--draft', '--format', 'all');
  assert.equal(r.code, 0, r.out);
  for (const f of ['launch', 'launch-vertical']) {
    assert.deepEqual(streams(`${f}.mp4`), ['h264', 'aac']);
    assert.ok(existsSync(join(ws, 'out', `${f}-cover.png`)));
  }
  for (const [, lufs] of r.out.matchAll(/(-[\d.]+) LUFS/g)) assert.ok(Math.abs(Number(lufs) + 14) < 1, lufs);
  // their own file, shorter than the film
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=1', join(ws, 'mine.wav')]);
  edit(join(ws, 'film.json'), (f) => { f.music = { file: 'mine.wav', licence: 'made for this test', from: 0.5 }; });
  const own = await launch(repo, 'render', '--draft');
  assert.equal(own.code, 0, own.out);
  assert.deepEqual(streams('launch.mp4'), ['h264', 'aac']);
  assert.match(readFileSync(join(ws, 'report.html'), 'utf8'), /made for this test/);
  edit(join(ws, 'film.json'), (f) => { delete f.music; });
  assert.equal((await launch(repo, 'render', '--draft')).code, 0);
  assert.deepEqual(streams('launch.mp4'), ['h264']);
});

test('a project that does not start: says what is missing, never pretends', { timeout: 120_000 }, async (t) => {
  const repo = join(temp(t), 'x');
  cpSync(join(ROOT, 'examples/wont-start'), repo, { recursive: true, filter: (p) => !/launch\/(?:takes|out|cut|report|BLOCKED)/.test(p) });
  const ws = join(repo, 'launch');
  const r = await launch(repo, 'shoot', '--yes');
  assert.equal(r.code, 2);
  assert.match(r.out, /TIDE_FEED_URL is not set/);
  const blocked = readFileSync(join(ws, 'BLOCKED.md'), 'utf8');
  assert.match(blocked, /launch import board/);
  assert.match(blocked, /at least 6 s/);
  assert.ok(!existsSync(join(ws, 'takes/board')));
  assert.equal((await launch(repo, 'check')).code, 1);
  await launch(repo, 'render', '--draft');
  assert.deepEqual(readdirSync(join(ws, 'out')).filter((f) => f.endsWith('.mp4')), ['animatic.mp4']);

  // Bring a recording: the film can be finished, and says where the picture came from.
  const mp4 = join(repo, 'mine.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=7', '-pix_fmt', 'yuv420p', mp4]);
  assert.equal((await launch(repo, 'import', 'board', mp4, '--by', 'the harbour')).code, 0);
  const now = await launch(repo, 'check');
  assert.equal(now.code, 0, now.out);
  assert.match(now.out, /1 seen/);
  assert.match(now.out, /was supplied/);
});

test('a command that fails on camera is not a take', { timeout: 60_000 }, async (t) => {
  const repo = project(t, { 'x.mjs': 'import "nope-not-here"', 'launch/demo.json': { repo: '..', takes: { x: { kind: 'terminal', steps: [{ run: 'node x.mjs' }] } } } });
  const r = await launch(repo, 'shoot', '--yes');
  assert.equal(r.code, 2);
  assert.match(r.out, /nope-not-here/);
  assert.ok(!existsSync(join(repo, 'launch/takes/x')));
});

test('the environment does not leak into a take', { timeout: 60_000 }, async (t) => {
  process.env.LAUNCH_TEST_SECRET = 'do-not-show-this';
  const repo = project(t, { '.env': 'A=1', 'launch/demo.json': { repo: '..', takes: { x: { kind: 'terminal', steps: [{ run: 'env | grep -c TEST_SECRET; ls -A; echo $HOME' }] } } } });
  const r = await launch(repo, 'shoot', '--yes');
  assert.equal(r.code, 0, r.out);
  const said = readFileSync(join(repo, 'launch/takes/x/session.cast'), 'utf8');
  assert.ok(!said.includes('do-not-show-this'));
  assert.match(said, /"0\\r\\n/);
  assert.ok(!said.includes('.env'), 'env files stay behind');
  assert.ok(!said.includes(process.env.HOME + '\\r'));
});

test('check catches words without proof, covered action and text that does not fit', { timeout: 90_000 }, async (t) => {
  const repo = freshRidge(t), ws = join(repo, 'launch');
  await launch(repo, 'shoot', '--yes');
  edit(join(ws, 'film.json'), (f) => {
    delete f.loop;
    f.scenes = [
      { id: 'a', duration: 8, shot: { take: 'run', camera: [{ on: 'output', seenAt: 'end' }] }, text: { text: 'Trusted by 9000 cities', place: 'center', size: 'xl' } },
      { id: 'b', duration: 8, text: { text: 'Averyveryverylongwordthatcannotbreakanywhere', size: 190, proof: { take: 'run', match: 'ten million rows' } } },
    ];
  });
  const r = await launch(repo, 'check');
  assert.equal(r.code, 1);
  assert.match(r.out, /"Trusted by 9000 cities" has no proof/);
  assert.match(r.out, /nothing in take "run" matches ten million rows/);
  assert.match(r.out, /a: text covers/);
  assert.match(r.out, /b: text "b-text-1" does not fit/);
});
