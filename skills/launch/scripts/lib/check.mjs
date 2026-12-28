import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cut, scenesOf } from './cut.mjs';
import { broken, ledger, loadTake, takesPrint } from './takes.mjs';
import { claims } from './claims.mjs';
import { mount } from './mount.mjs';
import { findSecrets } from './secrets.mjs';
import { musicOf } from './music.mjs';
import { hyperframes, probe, readJson, round, run, Stop } from './util.mjs';

const LENGTH = { wide: [15, 45], vertical: [10, 60], loop: [6, 10] };
const PHONE = 390; // CSS pixels across a common phone

export async function checkFormat(ws, format, { deep = true } = {}) {
  const c = await cut(ws, format);
  const errors = [], warnings = c.notes.map((n) => n);
  for (const p of c.pending) errors.push(`${p.scene}: take "${p.take}" is not filmed; this cut can only be an animatic`);
  const [lo, hi] = c.film.length?.[format] ?? LENGTH[format];
  if (c.duration < lo || c.duration > hi) errors.push(`${format} lasts ${c.duration} s; aim for ${lo} to ${hi} (or set "length" in film.json)`);
  if (c.kept.length) warnings.push(`kept your hand edits in ${c.kept.join(', ')}; film.json changes to those scenes do not show (use --force to regenerate)`);

  const m = await mount(c);
  const times = [];
  let clock = 0;
  for (const s of c.scenes) { for (let i = 0; i < 9; i++) times.push(round(clock + (s.duration * (i + 0.5)) / 9)); clock += s.duration; }
  const said = new Set();
  const say = (list, key, msg) => { if (!said.has(key)) { said.add(key); list.push(msg); } };
  const phone = PHONE / c.size[0];
  try {
    for (const t of times) {
      const rows = await m.page.evaluate((x) => { window.dispatchEvent(new CustomEvent('hf-seek', { detail: { time: x } })); return Launch.measure(x); }, t);
      for (const r of rows) {
        if (r.settling) continue;
        for (const x of r.texts) {
          if (x.outside || x.spills) say(errors, `fit-${x.id}`, `${r.scene}: text "${x.id}" does not fit the frame at ${round(r.t, 1)} s`);
          if (x.px * phone < 8.5) say(errors, `small-${x.id}`, `${r.scene}: text "${x.id}" is ${round(x.px * phone, 1)} px tall on a phone; make it at least ${Math.ceil(8.5 / phone)} px`);
        }
        for (const k of r.keeps) {
          const name = JSON.stringify(k.on);
          if (k.visible < 0.97) say(errors, `see-${r.scene}-${name}`, `${r.scene}: only ${Math.round(k.visible * 100)}% of ${name} is in frame at ${round(r.t, 1)} s`);
          if (k.covered > 0.04) say(errors, `cover-${r.scene}-${name}`, `${r.scene}: text covers ${Math.round(k.covered * 100)}% of ${name} at ${round(r.t, 1)} s`);
          if (k.typePx && k.typePx * phone < 5.5) say(warnings, `tiny-${r.scene}`, `${r.scene}: terminal text is ${round(k.typePx * phone, 1)} px on a phone. Fine as texture; move the camera closer if it must be read`);
        }
      }
    }
    errors.push(...m.errors.map((e) => `page error: ${e}`));
  } finally { await m.close(); }

  if (deep) {
    const r = await hyperframes(['lint', '--json'], { cwd: c.dir });
    try {
      const j = JSON.parse(r.out.slice(r.out.indexOf('{')));
      for (const f of j.findings ?? []) if (f.severity === 'error') errors.push(`HyperFrames: ${f.message}${f.fixHint ? ` ${f.fixHint}` : ''}`);
    } catch { warnings.push('HyperFrames lint gave no readable answer'); }
  }
  return { format, duration: c.duration, errors, warnings, cut: c };
}

export async function checkFilm(ws) {
  const errors = broken(ws).map((b) => `takes: ${b}`), warnings = [];
  const rows = await claims(ws);
  for (const r of rows) {
    if (['false', 'unproved', 'pending'].includes(r.status)) errors.push(`${r.scene}: "${r.text}" ${r.status === 'pending' ? 'waits for footage' : 'has no proof'}: ${r.why}`);
    else if (r.why) warnings.push(`${r.scene}: "${r.text}" ${r.why}`);
  }
  const film = readJson(join(ws, 'film.json'));
  try { musicOf(ws, film); } catch (e) { if (!(e instanceof Stop)) throw e; errors.push(`${e.message}. ${e.fix ?? ''}`); }
  const words = scenesOf(film, 'wide').flatMap((s) => [].concat(s.text ?? []).map((t) => t.text ?? t)).join('\n');
  for (const s of findSecrets(words)) errors.push(`film.json: on-screen text contains a possible ${s.kind}`);
  for (const id of Object.keys(ledger(ws))) {
    const take = await loadTake(ws, id);
    for (const s of findSecrets(take.lines.join('\n'))) errors.push(`take "${id}" shows a possible ${s.kind}. Film it again without it`);
    if (take.meta.source === 'supplied' && !take.screen) warnings.push(`take "${id}" was supplied: Launch cannot read text in it. Look for names, keys and tabs yourself`);
  }
  if (existsSync(join(ws, 'pitch.json'))) {
    const p = readJson(join(ws, 'pitch.json'));
    if ((p.openings ?? []).length < 2) warnings.push('pitch.json should compare two openings');
  } else warnings.push('there is no pitch.json with the two openings that were considered');
  return { errors, warnings, claims: rows, takes: takesPrint(ws) };
}

/** Reads every frame and all the sound of a finished file, so "it plays" is something we saw. */
export function checkFile(path, expected) {
  const errors = [];
  const r = run('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-map', '0:v:0', '-map', '0:a?', '-f', 'null', '-']);
  if (r.status !== 0 || r.stderr.trim()) errors.push(`${path} does not decode cleanly: ${r.stderr.trim().split('\n')[0]}`);
  const p = probe(path);
  if (expected && Math.abs(p.duration - expected) > 0.1) errors.push(`${path} lasts ${round(p.duration, 2)} s, not ${expected}`);
  return { ...p, errors };
}

/** How alike the last and first frames of a loop are: 1 is identical. */
export function seam(path) {
  const p = probe(path);
  const r = run('ffmpeg', ['-nostdin', '-i', path, '-sseof', '-0.2', '-i', path, '-filter_complex', `[0:v]trim=end_frame=1,setpts=0,scale=960:-2[a];[1:v]reverse,trim=end_frame=1,setpts=0,scale=960:-2[b];[a][b]ssim`, '-f', 'null', '-']);
  return { ssim: Number(/All:([\d.]+)/.exec(r.stderr)?.[1] ?? 0), duration: p.duration };
}

export function similarity(a, b) {
  const r = run('ffmpeg', ['-nostdin', '-i', a, '-i', b, '-filter_complex', '[0:v]scale=960:-2[a];[1:v]scale=960:-2[b];[a][b]ssim', '-f', 'null', '-']);
  return Number(/All:([\d.]+)/.exec(r.stderr)?.[1] ?? 0);
}
