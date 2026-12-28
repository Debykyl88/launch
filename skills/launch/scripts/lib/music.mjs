// The score. Written here, note by note, so there is no licence to clear; or a file the user brings, with its licence.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { ffmpeg, must, round, run, sha, Stop } from './util.mjs';

const RATE = 48000;
export const LOUDNESS = -14; // LUFS

/** Chords are semitones above the key, patterns are sixteenths of a bar, tunes are [sixteenth of two bars, length, note of the chord].
    `bpm` is a range: the exact tempo is chosen to fit the cuts. */
const TUNES = [
  [[0, 2, 2], [3, 2, 3], [6, 3, 2], [10, 2, 1], [12, 3, 2], [16, 2, 3], [19, 2, 2], [22, 3, 3], [26, 2, 2], [28, 4, 1]],
  [[0, 3, 3], [4, 1, 2], [6, 2, 3], [8, 3, 1], [14, 2, 2], [16, 3, 3], [20, 1, 2], [22, 2, 1], [24, 6, 2]],
  [[2, 2, 1], [4, 2, 2], [6, 3, 3], [12, 2, 2], [14, 2, 1], [18, 2, 1], [20, 2, 2], [22, 3, 3], [27, 4, 2]],
];
export const MOODS = {
  bright: { about: 'upbeat and optimistic', bpm: [116, 126], keys: [60, 62, 65], chords: [[0, 4, 7, 12], [7, 11, 14, 19], [9, 12, 16, 21], [5, 9, 12, 17]], tense: [[9, 12, 16, 21], [2, 5, 9, 14]], drums: true, stabs: [[0, 3, 6, 10, 13], [2, 6, 10, 14], [0, 3, 6, 11, 14]], bass: [[0, 3, 6, 8, 11, 14], [0, 2, 6, 8, 10, 14]], tunes: TUNES },
  drive: { about: 'fast and electronic', bpm: [126, 138], keys: [57, 59, 62], chords: [[0, 3, 7, 12], [8, 12, 15, 20], [3, 7, 10, 15], [10, 14, 17, 22]], tense: [[0, 3, 7, 12], [1, 5, 8, 13]], drums: true, stabs: [[0, 3, 6, 8, 11, 14], [2, 6, 10, 14]], bass: [[2, 3, 6, 7, 10, 11, 14, 15], [0, 2, 3, 6, 8, 10, 11, 14]], tunes: TUNES },
  calm: { about: 'relaxed and warm, no drums', bpm: [84, 100], keys: [60, 63, 65], chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 12, 14, 17]], tense: [[9, 12, 16, 19], [2, 5, 9, 12]], drums: false, stabs: [[]], bass: [[]], tunes: TUNES },
};

/** film.json "music": a mood, { mood, seed }, { file, licence, from }, or nothing. */
export function musicOf(ws, film) {
  const m = film.music;
  if (!m || m === 'none') return null;
  const o = typeof m === 'string' ? { mood: m } : m;
  if (o.file) {
    const path = resolve(ws, o.file);
    if (!existsSync(path)) throw new Stop(`music: ${o.file} is missing`, 'The path is relative to the workspace.');
    if (!String(o.licence ?? '').trim()) throw new Stop(`music: ${o.file} has no licence`, 'Add "licence": where it comes from and why you may publish it. Or use a mood, which needs none.');
    return { file: path, name: relative(ws, path), licence: o.licence, from: o.from ?? 0 };
  }
  if (!MOODS[o.mood]) throw new Stop(`music: mood "${o.mood}" is unknown`, `Use ${Object.keys(MOODS).join(', ')}, none, or { "file": …, "licence": … }.`);
  return { mood: o.mood, seed: String(o.seed ?? film.title ?? 'launch') };
}

/** Whole beats for every scene, so each cut is a downbeat. The tempo leans a little from scene to scene; this finds the one that leans least. */
export function fitTempo(durations, [lo, hi]) {
  const held = durations.slice(0, -1);
  let best;
  for (let bpm = lo; bpm <= hi + 1e-9; bpm += 0.1) {
    const beats = held.map((d) => Math.max(1, Math.round((d * bpm) / 60)));
    const lean = Math.max(0, ...held.map((d, i) => Math.abs((beats[i] * 60) / d / bpm - 1)));
    if (!best || lean < best.lean - 1e-9) best = { bpm: round(bpm, 1), lean: round(lean, 4), beats };
  }
  const beat = [...held.map((d, i) => d / best.beats[i]), 60 / best.bpm];
  return { ...best, beat, beats: [...best.beats, durations.at(-1) / beat.at(-1)] };
}

/** What a scene can feel like. film.json "feel" picks one; otherwise the film builds, stays full from the longest scene on, and ends. */
export const FEELS = ['open', 'build', 'full', 'tense', 'end'];
export function feelsOf(scenes) {
  const last = scenes.length - 1, long = scenes.map((s) => s.duration), peak = long.indexOf(Math.max(...long.slice(0, Math.max(1, last))));
  return scenes.map((s, i) => {
    if (s.feel !== undefined && !FEELS.includes(s.feel)) throw new Stop(`scene "${s.id}": feel "${s.feel}" is unknown`, `Use ${FEELS.join(', ')}.`);
    return s.feel ?? (i === last && last > 0 ? 'end' : i >= peak ? 'full' : i === 0 ? 'open' : 'build');
  });
}

const random = (seed) => { let a = parseInt(sha(seed).slice(0, 8), 16); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Returns { left, right } samples. `cues` are things that happen on screen: { t, type, over }, in seconds of the film. Same input, same music. */
export function compose({ mood, seed }, scenes, cues = []) {
  const M = MOODS[mood], rnd = random(`${mood}:${seed}`), long = scenes.map((s) => s.duration), total = long.reduce((a, b) => a + b, 0), N = Math.round(total * RATE);
  const tempo = fitTempo(long, M.bpm), feels = feelsOf(scenes), cuts = long.map((_, i) => long.slice(0, i).reduce((a, b) => a + b, 0));
  const pick = (list) => list[Math.floor(rnd() * list.length)], key = pick(M.keys);
  const bus = () => [new Float32Array(N), new Float32Array(N)];
  const tonal = bus(), bright = bus(), drums = bus(), duck = new Float32Array(N).fill(1);

  // instruments
  const play = (out, t, length, pan, voice) => {
    const from = Math.max(0, Math.round(t * RATE)), n = Math.min(N - from, Math.round(length * RATE)), l = Math.cos((pan + 1) * Math.PI / 4), r = Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < n; i++) { const v = voice(i / RATE); out[0][from + i] += v * l; out[1][from + i] += v * r; }
  };
  const filter = () => { let low = 0, band = 0; return (x, cut, q = 0.7) => { const f = 2 * Math.sin(Math.PI * Math.min(cut, 7500) / RATE); let high; for (let i = 0; i < 2; i++) { low += (f / 2) * band; high = x - low - q * band; band += (f / 2) * high; } return { low, band, high }; }; };
  const saw = (f) => { let p = rnd(); const d = f / RATE; return () => { p += d; if (p >= 1) p -= 1; let v = 2 * p - 1; if (p < d) { const x = p / d; v -= x + x - x * x - 1; } else if (p > 1 - d) { const x = (p - 1) / d; v -= x * x + x + x + 1; } return v; }; };
  const edge = (x, length, a = 0.004, r = 0.03) => Math.min(1, x / a) * Math.min(1, Math.max(0, (length - x) / r));
  const stab = (t, length, notes, gain, open) => {
    for (const [i, n] of notes.entries()) for (const c of [-0.08, 0.08]) { const s = saw(hz(n + c)), f = filter(); play(tonal, t, length, (c > 0 ? 0.6 : -0.6) * (i % 2 ? 1 : 0.6), (x) => gain * edge(x, length) * f(s(), 350 + open * Math.exp(-x * 9)).low); }
  };
  const pad = (t, length, notes, gain, from = 700, to = from) => {
    const hold = length + 0.2;
    for (const n of notes) for (const c of [-0.06, 0.06]) { const s = saw(hz(n + c)), f = filter(); play(tonal, t, hold, c > 0 ? 0.8 : -0.8, (x) => gain * edge(x, hold, 0.12, 0.2) * f(s(), from + (to - from) * (x / hold)).low); }
  };
  const bass = (t, length, midi, gain, open = 900) => {
    const s = saw(hz(midi)), f = filter(), w = 2 * Math.PI * hz(midi);
    play(tonal, t, length, 0, (x) => gain * edge(x, length, 0.004, 0.02) * (0.7 * Math.sin(w * x) + 0.8 * f(s(), 180 + open * Math.exp(-x * 14)).low));
  };
  const bell = (t, midi, gain, pan = 0, decay = 5) => { const w = 2 * Math.PI * hz(midi); play(bright, t, 5 / decay, pan, (x) => gain * Math.min(1, x / 0.002) * Math.exp(-x * decay) * Math.sin(w * x + 1.6 * Math.exp(-x * decay * 2.5) * Math.sin(2 * w * x))); };
  const lead = (t, length, midi, gain) => { const w = 2 * Math.PI * hz(midi); play(bright, t, length + 0.08, 0.1, (x) => { const p = w * x + 0.12 * Math.sin(34 * x) * Math.min(1, x * 4); return gain * edge(x, length + 0.08, 0.006, 0.08) * Math.exp(-x * 2.2) * (Math.sin(p) + 0.33 * Math.sin(3 * p) + 0.16 * Math.sin(5 * p)); }); };
  const kick = (t, gain) => {
    play(drums, t, 0.32, 0, (x) => gain * Math.min(1, x / 0.0008) * Math.exp(-x * 11) * Math.sin(2 * Math.PI * (50 * x + 4.2 * (1 - Math.exp(-38 * x)))) + gain * 0.25 * Math.exp(-x * 400) * (rnd() * 2 - 1));
    const from = Math.round(t * RATE), n = 0.2 * RATE;
    for (let i = 0; i < n && from + i < N; i++) duck[from + i] = Math.min(duck[from + i], 0.3 + 0.7 * (i / n));
  };
  const hiss = (t, length, gain, pan, shape, tone, part = 'band', q = 0.7) => { const f = filter(); play(drums, t, length, pan, (x) => gain * shape(x) * f(rnd() * 2 - 1, tone(x), q)[part]); };
  const hat = (t, gain, open) => hiss(t, open ? 0.2 : 0.06, gain, 0.25, (x) => Math.exp(-x * (open ? 18 : 75)), () => 7400, 'high');
  const clap = (t, gain) => { hiss(t, 0.22, gain, -0.05, (x) => Math.exp(-x * 19) * (x < 0.03 ? 0.35 + 0.65 * (1 - ((x * 100) % 1)) : 1), () => 1700); };
  const snare = (t, gain) => hiss(t, 0.1, gain, 0, (x) => Math.exp(-x * 38), () => 2300);
  const sweep = (t, length, gain, a, b) => hiss(t, length, gain, 0, (x) => (x / length) ** 2 * Math.min(1, (length - x) / 0.01), (x) => a * (b / a) ** (x / length), 'band', 0.35);
  const impact = (t, gain) => { hiss(t, 1.1, gain * 0.34, 0.1, (x) => Math.exp(-x * 4.5), () => 5200, 'high'); play(drums, t, 0.7, 0, (x) => gain * 0.5 * Math.exp(-x * 5) * Math.sin(2 * Math.PI * (38 * x + 3 * (1 - Math.exp(-14 * x))))); };

  // the clock: every scene has its own whole number of beats
  const where = (t) => { const i = Math.max(0, cuts.findLastIndex((c) => c <= t + 1e-6)); return { i, step: (t - cuts[i]) / (tempo.beat[i] / 4) }; };
  const snap = (t) => { const { i, step } = where(t); return { i, step: Math.round(step), t: cuts[i] + Math.round(step) * (tempo.beat[i] / 4) }; };
  // tension lets go on the beat where the thing it was waiting for is pointed at
  const release = feels.map((f, i) => { const m = f === 'tense' && cues.filter((c) => c.type === 'mark' && where(c.t).i === i).at(-1); return m ? Math.round(where(m.t).step / 4) * 4 : Infinity; });
  const chordAt = (i, step) => { const bar = Math.floor(step / 16); return feels[i] === 'tense' && step < release[i] ? M.tense[bar % M.tense.length] : feels[i] === 'end' ? M.chords[bar % 2 ? M.chords.length - 1 : 0] : M.chords[bar % M.chords.length]; };
  const low = (c) => key - 24 + (c[0] > 6 ? c[0] - 12 : c[0]);

  const stabs = pick(M.stabs), line = pick(M.bass), tune = pick(M.tunes);
  for (const [i, feel] of feels.entries()) {
    const beat = tempo.beat[i], s16 = beat / 4, steps = Math.floor(tempo.beats[i] * 4 + 1e-6), cut = cuts[i], nextFeel = feels[i + 1];
    const stop = feel === 'end' ? Math.max(4, Math.floor((steps - 5) / 4) * 4) : steps; // the last chord rings from here
    if (i > 0) impact(cut, feel === 'tense' ? 0.6 : 1);
    if (nextFeel) { // lean into the next scene: a roll and a rise, or a held breath before something goes wrong
      const len = Math.min(4, tempo.beats[i] / 2) * beat;
      sweep(cut + long[i] - len, len, nextFeel === 'tense' ? 0.3 : 0.5, 400, 6500);
      if (M.drums && nextFeel !== 'tense') for (let k = 0; k < 4; k++) snare(cut + long[i] - (4 - k) * s16, 0.3 + k * 0.14);
    }
    for (let k = 0; k < stop; k++) {
      const t = cut + k * s16, p = k % 16, chord = chordAt(i, k), root = low(chord), now = feel === 'tense' && k >= release[i] ? 'full' : feel, high = now === 'full' || now === 'end';
      const breath = nextFeel === 'tense' && k >= steps - 4;
      const left = Math.min(16, stop - k) * s16;
      if (p === 0 || k === release[i]) pad(t, Math.min(left, (16 - p) * s16), chord.map((n) => key + n - 12), now === 'tense' ? 0.055 : 0.04, now === 'tense' ? 350 : 900, now === 'tense' ? 1500 : 1400);
      if (k === release[i]) impact(t, 0.9);
      if (breath) continue;
      if (now === 'tense') {
        if (p % 2 === 0) bass(t, s16 * 1.3, root, 0.2, 300 + 900 * (k / Math.min(steps, release[i])));
        if (M.drums) { if (p === 0 || p === 10) kick(t, 0.75); if (p % 4 === 2) hat(t, 0.12); }
        continue;
      }
      if (M.drums) {
        if (p % 4 === 0) kick(t, 0.9);
        if (p % 8 === 4 && now !== 'open') clap(t, 0.85);
        if (p % 4 === 2) hat(t, high ? 0.32 : 0.22, high);
        else if (now !== 'open') hat(t, p % 2 ? 0.1 : 0.15);
        if (line.includes(p)) bass(t, s16 * 1.5, root + (p === 14 ? 12 : 0), 0.26);
        if (stabs.includes(p)) stab(t, s16 * (now === 'open' ? 1 : 1.7), chord.map((n) => key + n), now === 'open' ? 0.06 : 0.085, high ? 4200 : now === 'open' ? 1500 : 2600);
      } else {
        if (p % 8 === 0) bass(t, s16 * 7, root, 0.2, 300);
        if (p % 2 === 0) bell(t, key + chord[[0, 2, 1, 3, 2, 1, 3, 2][p / 2]] + (high && p % 8 === 4 ? 12 : 0), now === 'open' ? 0.09 : 0.12, p % 4 ? 0.4 : -0.4, 4);
      }
      if (high) { const n = tune.find(([at]) => at === k % 32); if (n) lead(t, n[1] * s16, key + 12 + chord[n[2]], 0.13); }
    }
    if (feel === 'end') {
      const t = cut + stop * s16, c = M.chords[0], ring = cut + long[i] - t;
      impact(t, 1.1); if (M.drums) { kick(t, 1); clap(t, 0.8); }
      stab(t, ring, c.map((n) => key + n), 0.09, 5000); pad(t, ring, c.map((n) => key + n - 12), 0.06, 1800, 500); bass(t, Math.min(ring, 1.2), key - 24, 0.3);
      c.forEach((n, k) => bell(t + k * 0.03, key + 12 + n, 0.14, k % 2 ? 0.5 : -0.5, 2));
    }
  }

  // what happens on screen, played in key and on the grid
  const taken = new Set(), lines = {};
  for (const c of [...cues].sort((a, b) => a.t - b.t)) {
    if (c.t < 0 || c.t >= total - 0.05) continue;
    if (c.type === 'move') { sweep(c.t, c.over, 0.42, 500, 3800); hiss(c.t + c.over, 0.3, 0.3, 0, (x) => Math.exp(-x * 14), (x) => 3800 * Math.exp(-x * 7) + 200); continue; }
    let at = snap(c.t);
    if (c.type === 'line') for (let k = 0; k < 6 && taken.has(`${at.i}:${at.step}`); k++) at = { ...at, step: at.step + 1, t: at.t + tempo.beat[at.i] / 4 };
    const slot = `${at.i}:${at.step}`, chord = chordAt(at.i, at.step);
    if (c.type === 'key') { if (!taken.has(slot)) { hat(at.t, 0.16); bell(at.t, key + 24 + chord[at.step % 2 ? 2 : 0], 0.045, 0.3, 28); } taken.add(slot); }
    if (c.type === 'line') { if (taken.has(slot)) continue; taken.add(slot); const n = lines[at.i] = (lines[at.i] ?? -1) + 1; bell(at.t, key + 12 + chord[n % 4] + 12 * Math.min(1, Math.floor((n % 8) / 4)), 0.17, n % 2 ? 0.45 : -0.45, 9); }
    if (c.type === 'text') { bell(at.t, key + 12 + chord[1], 0.12, -0.3, 6); bell(at.t + tempo.beat[at.i] / 4, key + 12 + chord[3], 0.14, 0.3, 6); }
    if (c.type === 'mark' || c.type === 'hit') { chord.concat(chord[0] + 12).forEach((n, k) => bell(at.t + k * tempo.beat[at.i] / 8, key + 12 + n, 0.17, k % 2 ? 0.5 : -0.5, 4)); if (c.type === 'hit') impact(at.t, 0.7); }
  }

  // echo for the bright things, a small room for everything with a pitch
  const out = bus(), echo = Math.round(tempo.beat[0] * 0.75 * RATE), sizes = [[0.0297, 0.0371, 0.0411, 0.0437], [0.0307, 0.0361, 0.0419, 0.0443]];
  for (const c of [0, 1]) for (let i = echo; i < N; i++) bright[c][i] += 0.24 * bright[1 - c][i - echo];
  for (const c of [0, 1]) {
    for (let i = 0; i < N; i++) tonal[c][i] = tonal[c][i] * duck[i] + bright[c][i] * (0.6 + 0.4 * duck[i]);
    for (const size of sizes[c]) {
      const d = Math.round(size * RATE), hold = new Float32Array(d);
      let soft = 0;
      for (let i = 0; i < N; i++) { const y = hold[i % d]; soft += 0.45 * (y - soft); hold[i % d] = tonal[c][i] + soft * 0.74; out[c][i] += y * 0.06; }
    }
    const fade = Math.min(0.9, total / 4) * RATE;
    for (let i = 0; i < N; i++) out[c][i] = Math.tanh(1.15 * (tonal[c][i] + 0.8 * drums[c][i] + out[c][i])) * Math.min(1, i / 240, (N - 1 - i) / fade);
  }
  return { left: out[0], right: out[1], bpm: tempo.bpm, lean: tempo.lean };
}

function wav({ left, right }) {
  const n = left.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(left[i] * 32767), 44 + i * 4); b.writeInt16LE(Math.round(right[i] * 32767), 46 + i * 4); }
  return b;
}

/** Integrated loudness and true peak of what a viewer hears. */
export function loudness(path) {
  const r = run('ffmpeg', ['-hide_banner', '-nostdin', '-i', path, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  const said = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  return { lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(said)?.[1] ?? -Infinity), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(said)?.[1] ?? -Infinity) };
}

/** Writes a finished, levelled WAV of exactly the film's length. */
export function score(music, scenes, cues, out) {
  const total = round(scenes.reduce((n, x) => n + x.duration, 0)), raw = `${out}.raw.wav`;
  mkdirSync(dirname(out), { recursive: true });
  let made = {};
  if (music.file) {
    const kinds = must('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', music.file]);
    if (!/audio/.test(kinds)) throw new Stop(`music: ${music.name} has no sound in it`);
    const fade = Math.min(1.4, total / 4);
    ffmpeg(['-stream_loop', '-1', '-i', music.file, '-map', '0:a:0', '-af', `atrim=start=${music.from}:duration=${total},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${round(total - fade)}:d=${round(fade)}`, '-ar', String(RATE), '-ac', '2', raw]);
  } else {
    const { bpm, lean } = made = compose(music, scenes, cues);
    writeFileSync(raw, wav(made));
    made = { bpm, lean };
  }
  const { lufs } = loudness(raw);
  if (!(lufs > -60)) throw new Stop('music: there is only silence in it');
  // limit at four times the rate, so peaks between samples are caught too
  ffmpeg(['-i', raw, '-af', `volume=${round(LOUDNESS - lufs, 2)}dB,aresample=${RATE * 4},alimiter=limit=0.8:level=false,aresample=${RATE}`, '-c:a', 'pcm_s16le', out]);
  rmSync(raw);
  return { ...made, seconds: total };
}
