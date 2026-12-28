import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cut } from './cut.mjs';
import { checkFile, seam } from './check.mjs';
import { ffmpeg, hyperframes, hyperframesVersion, probe, round, shaFile, Stop, VERSION } from './util.mjs';
import { mount } from './mount.mjs';
import { loudness, musicOf, score } from './music.mjs';

export const outName = (format, pending) => `${pending ? 'animatic' : 'launch'}${format === 'wide' ? '' : '-' + format}.mp4`;

export async function render(ws, format, { draft = false, force = false, say = () => {}, fps } = {}) {
  const c = await cut(ws, format, { force });
  const music = format === 'loop' ? null : musicOf(ws, c.film); // a README loop plays muted
  const outDir = join(ws, 'out');
  mkdirSync(outDir, { recursive: true });
  const name = outName(format, c.pending.length > 0), out = join(outDir, name), raw = join(outDir, `.${name}.raw.mp4`);
  say(`rendering ${name} (${c.duration} s${draft ? ', draft' : ''})`);
  const r = await hyperframes(['render', '--fps', String(fps ?? c.fps), '--quality', draft ? 'draft' : 'delivery', '--video-frame-format', 'png', '--quiet', '-o', raw], { cwd: c.dir });
  if (r.status !== 0 || !existsSync(raw)) throw new Stop(`HyperFrames could not render ${format}:\n${(r.err + r.out).trim().split('\n').slice(-12).join('\n')}`, 'Run `launch check` for the cause.');
  const wav = join(outDir, `.${name}.wav`), made = music && score(music, c.scenes, c.cues, wav);
  ffmpeg(['-i', raw, ...(music ? ['-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-t', String(c.duration)] : ['-map', '0', '-c', 'copy']), '-map_metadata', '-1', '-metadata', `title=${c.film.title ?? ''}`, '-metadata', `comment=Made with Launch ${VERSION}, HyperFrames ${hyperframesVersion()}. Takes ${c.takes}.`, '-movflags', '+faststart', out]);
  rmSync(raw); rmSync(wav, { force: true });
  const facts = checkFile(out, c.duration);
  if (facts.errors.length) throw new Stop(facts.errors.join('\n'));
  const result = { format, file: out, ...facts, sha256: shaFile(out), pending: c.pending, takes: c.takes };
  if (music) {
    result.music = { mood: music.mood, file: music.name, licence: music.licence, bpm: made.bpm };
    result.lufs = loudness(out).lufs;
  }
  if (format !== 'loop' && !c.pending.length && !c.film.blame) result.cover = cover(c, out, out.replace('.mp4', '-cover.png'));
  if (format === 'loop') {
    result.seam = seam(out).ssim;
    result.webp = join(outDir, name.replace('.mp4', '.webp'));
    result.webpBytes = loopImage(out, result.webp);
  }
  return result;
}

/** The picture a feed shows before anyone presses play: film.json "cover", or the end of the longest scene. */
export function cover(c, mp4, png) {
  const longest = c.scenes.reduce((a, b) => (b.duration > a.duration ? b : a)), want = { scene: longest.id, ...c.film.cover };
  const i = c.scenes.findIndex((s) => s.id === want.scene);
  if (i < 0) throw new Stop(`cover: there is no scene "${want.scene}"`);
  const s = c.scenes[i], start = c.scenes.slice(0, i).reduce((n, x) => n + x.duration, 0);
  ffmpeg(['-ss', String(round(start + Math.min(want.at ?? s.duration * 0.9, s.duration - 0.1))), '-i', mp4, '-frames:v', '1', png]);
  return png;
}

/** GitHub shows an animated image in a README from the repo itself; an MP4 there is only a link. */
export function loopImage(mp4, webp) {
  // Below about 95, the encoder skips small differences and the last scene shows through dark ones. Give up size and frames first.
  for (const [w, f] of [[1080, 15], [960, 15], [960, 12], [840, 12], [720, 12]]) {
    ffmpeg(['-i', mp4, '-vf', `fps=${f},scale=${w}:-2:flags=lanczos`, '-c:v', 'libwebp_anim', '-quality', '95', '-compression_level', '4', '-loop', '0', '-an', webp]);
    if (statSync(webp).size < 5_000_000) break;
  }
  return statSync(webp).size;
}

/** Quick look: stills at chosen moments, in one sheet, straight from the cut. No render needed. */
export async function sheet(ws, format, { at, phone = false, out } = {}) {
  const c = await cut(ws, format);
  const times = [];
  let clock = 0;
  for (const s of c.scenes) { times.push(...(at ?? [0.12, 0.5, 0.94]).map((u) => round(clock + s.duration * u))); clock += s.duration; }
  const m = await mount(c), tmp = join(ws, 'out', `.sheet-${format}`);
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  try {
    for (const [i, t] of times.entries()) {
      await m.page.evaluate((x) => window.seekTo(x), t);
      await m.page.screenshot({ path: join(tmp, `${String(i).padStart(3, '0')}.png`) });
    }
  } finally { await m.close(); }
  const wide = c.size[0] > c.size[1], cols = at?.length ?? 3, w = phone ? 390 : wide ? 640 : 300;
  const file = out ?? join(ws, 'out', `sheet-${format}${phone ? '-phone' : ''}.png`);
  ffmpeg(['-framerate', '1', '-i', join(tmp, '%03d.png'), '-vf', `scale=${w}:-2:flags=area,tile=${cols}x${Math.ceil(times.length / cols)}:padding=8:color=gray`, '-frames:v', '1', file]);
  rmSync(tmp, { recursive: true });
  if (m.errors.length) throw new Stop(`the cut has errors: ${m.errors.join('; ')}`);
  return { file, times };
}

/** Stills from a finished file, so what is judged is what ships. */
export function filmstrip(path, { every = 1, width = 480, cols = 5, out }) {
  const p = probe(path), n = Math.ceil(p.duration / every);
  ffmpeg(['-i', path, '-vf', `fps=1/${every}:round=up:start_time=0,scale=${width}:-2:flags=area,tile=${cols}x${Math.ceil(n / cols)}:padding=6:color=gray`, '-frames:v', '1', out]);
  return out;
}
