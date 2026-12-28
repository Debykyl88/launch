// film.json + sealed takes -> a HyperFrames project you can open, edit and render.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { esc, ffmpeg, jsonForScript, readJson, round, sha, SKILL, Stop, write, writeJson, hyperframesVersion } from './util.mjs';
import { CELL, trimIdle } from './terminal.mjs';
import { broken, loadTake, regionAt, takesPrint } from './takes.mjs';

export const FORMATS = { wide: [1920, 1080], vertical: [1080, 1920], loop: [1920, 1080] };
const SIZES = { wide: { xl: 148, l: 104, m: 68, s: 46 }, vertical: { xl: 132, l: 100, m: 70, s: 50 } };
const ANSI = ['#2b3038', '#e5534b', '#57ab5a', '#c69026', '#539bf5', '#b083f0', '#39c5cf', '#c8d0d9', '#768390', '#ff938a', '#8ddb8c', '#eac55f', '#96d0ff', '#dcbdfb', '#76e3ea', '#ffffff'];

/** Applies `"vertical": {...}` / `"loop": {...}` notes at any depth. */
export function forFormat(node, format) {
  if (Array.isArray(node)) return node.map((n) => forFormat(n, format));
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) if (!(k in FORMATS) || typeof v !== 'object') out[k] = forFormat(v, format);
  return node[format] && typeof node[format] === 'object' ? { ...out, ...forFormat(node[format], format) } : out;
}

export function scenesOf(film, format) {
  let list = film.scenes ?? [];
  if (format === 'loop') {
    if (!film.loop?.scenes?.length) throw new Stop('film.json has no loop', 'Add "loop": {"scenes": [...]} with 6 to 10 seconds of scenes.');
    list = film.loop.scenes.map((s) => {
      if (!s.use) return s;
      const base = film.scenes.find((x) => x.id === s.use);
      if (!base) throw new Stop(`loop uses "${s.use}", which is not a scene`);
      return { ...base, ...s, id: s.id ?? base.id };
    });
  }
  const scenes = list.map((s) => forFormat(s, format));
  const ids = new Set();
  for (const s of scenes) {
    if (!/^[a-z][a-z0-9-]*$/.test(s.id ?? '')) throw new Stop(`"${s.id}" is not a usable scene id`, 'Start with a letter; use lowercase letters, digits and dashes.');
    if (ids.has(s.id)) throw new Stop(`two scenes are called "${s.id}"`);
    ids.add(s.id);
    if (!(s.duration > 0)) throw new Stop(`scene "${s.id}" needs a duration in seconds`);
  }
  return scenes;
}

/** Moments of a terminal take the music can follow: a key pressed, a line printed. Times are the take's. */
export function beatsOfScreen(screen) {
  const rows = {}, out = [], len = (r) => (r ?? []).reduce((n, x) => Math.max(n, x[0] + x[1].trimEnd().length), 0);
  for (const f of screen.frames) {
    const changed = Object.entries(f.rows), one = changed.length === 1 && len(changed[0][1]) - len(rows[changed[0][0]]);
    const fresh = changed.filter(([y, r]) => len(r) > 2 && !len(rows[y])).length;
    if (fresh) for (let i = 0; i < Math.min(fresh, 6); i++) out.push({ t: f.t, type: 'line' });
    else if (one > 0 && one < 3) out.push({ t: f.t, type: 'key' });
    for (const [y, r] of changed) rows[y] = r;
  }
  return out;
}

const moment = (take, v, fallback) => {
  if (v === undefined) return fallback;
  if (typeof v === 'number') return Math.min(v, take.duration || v);
  const m = /^@?([\w-]+)\s*([+-]\s*[\d.]+)?$/.exec(v);
  if (!m || !(m[1] in take.marks)) throw new Stop(`take "${take.id}" has no mark ${v}`, `Marks: ${Object.keys(take.marks).join(', ')}`);
  return Math.max(0, take.marks[m[1]] + Number((m[2] ?? '0').replace(/\s/g, '')));
};

const PLACES = { full: [0, 0, 1, 1], left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5] };
const INTO = { full: [0, 0, 1, 1], left: [0, 0, 0.62, 1], right: [0.38, 0, 0.62, 1], top: [0, 0, 1, 0.62], bottom: [0, 0.38, 1, 0.62], middle: [0, 0.2, 1, 0.6] };

export function solveView(take, box, key, region) {
  const [, , W, H] = box;
  const into = Array.isArray(key.into) ? key.into : INTO[key.into ?? 'full'];
  if (!into) throw new Stop(`camera: into "${key.into}" is unknown`, `Use ${Object.keys(INTO).join(', ')} or [x, y, width, height] from 0 to 1.`);
  const [x, y, w, h] = region, whole = key.on === 'screen' || key.on === undefined;
  const fill = key.fill ?? (whole ? 1 : 0.86);
  let s = Math.min((W * into[2] * fill) / w, (H * into[3] * fill) / h);
  if (whole && !key.into && key.fit === 'cover') s = Math.max(W / w, H / h);
  let cx = x + w / 2 - (W * (into[0] + into[2] / 2) - W / 2) / s;
  let cy = y + h / 2 - (H * (into[1] + into[3] / 2) - H / 2) / s;
  if (!take.screen && !key.into && !key.loose) { // stay on the page where the page is big enough
    const [tw, th] = take.size;
    if (W / s <= tw + 0.5) cx = Math.min(tw - W / 2 / s, Math.max(W / 2 / s, cx));
    if (H / s <= th + 0.5) cy = Math.min(th - H / 2 / s, Math.max(H / 2 / s, cy));
  }
  return { s, x: cx, y: cy };
}

function pencil([x, y, w, h], seed = 1) { // a loop drawn by hand: overshoots its start, never quite an ellipse
  const n = (i) => Math.sin(seed * 12.9 + i * 78.2) * 0.5, rx = w / 2 + h * 0.55 + 6, ry = h / 2 + (h < 40 ? 7 : h * 0.42 + 4), /* one line of type: stay out of its neighbours */ cx = x + w / 2, cy = y + h / 2;
  const p = Array.from({ length: 15 }, (_, i) => { const a = -2.2 + (i / 12.4) * Math.PI * 2, g = 1 + n(i) * 0.05 + (i / 14) * 0.05; return [cx + Math.cos(a) * rx * g, cy + Math.sin(a) * ry * g]; });
  return p.reduce((d, q, i) => { if (!i) return `M${q.map((v) => v.toFixed(1))}`; const a = p[Math.max(0, i - 2)], b = p[i - 1], c = p[Math.min(p.length - 1, i + 1)]; return d + `C${[b[0] + (q[0] - a[0]) / 6, b[1] + (q[1] - a[1]) / 6, q[0] - (c[0] - b[0]) / 6, q[1] - (c[1] - b[1]) / 6, q[0], q[1]].map((v) => v.toFixed(1))}`; }, '');
}
function markPath(type, [x, y, w, h], seed) {
  if (type === 'circle') return pencil([x, y, w, h], seed);
  if (type === 'underline') return `M${x - 2},${y + h + 3}C${x + w * 0.3},${y + h + 1} ${x + w * 0.7},${y + h + 6} ${x + w + 3},${y + h + 2}`;
  if (type === 'box') return `M${x - 6},${y - 4}H${x + w + 6}V${y + h + 4}H${x - 6}Z`;
  throw new Stop(`mark type "${type}" is unknown`, 'Use circle, box, underline or spot.');
}

const textPlace = (place, margin, [top, bottom] = [0, 0]) => { // top and bottom: strips an app covers with its own buttons
  const v = /top/.test(place) ? `top:${Math.max(margin, top)}px` : /bottom/.test(place) ? `bottom:${Math.max(margin, bottom)}px` : 'top:50%;--ty:-50%';
  const h = /left/.test(place) ? `left:${margin}px;text-align:left` : /right/.test(place) ? `right:${margin}px;text-align:right` : 'left:50%;--tx:-50%;text-align:center';
  return `${v};${h}`;
};

export async function cut(ws, format = 'wide', { force = false } = {}) {
  if (!FORMATS[format]) throw new Stop(`format "${format}" is unknown`, `Use ${Object.keys(FORMATS).join(', ')}.`);
  const bad = broken(ws);
  if (bad.length) throw new Stop(`a take is not what was filmed: ${bad.join('; ')}`, 'Restore it from git, or film it again with --retake.');
  const film = readJson(join(ws, 'film.json'));
  const [W, H] = FORMATS[format], shape = W > H ? 'wide' : 'vertical';
  const scenes = scenesOf(film, format);
  const look = forFormat({ ground: '#101418', ink: '#f4f6f8', accent: '#ffb52e', display: 'Archivo', weight: 700, motion: 'rise', margin: 0.055, ...film.look }, format);
  const term = { bg: look.ground, fg: look.ink, cursor: look.accent, ansi: ANSI, weight: 400, ...look.terminal };
  if (term.ansi.length !== 16) throw new Stop('look.terminal.ansi needs 16 colours');
  const dir = join(ws, 'cut', format), fps = film.fps ?? 30;
  const manifestPath = join(dir, 'launch-cut.json');
  const previous = existsSync(manifestPath) ? readJson(manifestPath) : { files: {} };
  const edited = Object.entries(previous.files).filter(([f, h]) => existsSync(join(dir, f)) && sha(readFileSync(join(dir, f))) !== h).map(([f]) => f);
  if (!force) { mkdirSync(dir, { recursive: true }); } else rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'assets/fonts'), { recursive: true }); mkdirSync(join(dir, 'compositions'), { recursive: true });

  const fonts = [
    { family: 'Archivo', file: join(SKILL, 'assets/archivo-variable.woff2'), weight: '100 900', stretch: '62% 125%' },
    { family: 'Commit Mono', file: join(SKILL, 'assets/commit-mono-400.woff2'), weight: '400' },
    { family: 'Commit Mono', file: join(SKILL, 'assets/commit-mono-700.woff2'), weight: '700' },
    ...(look.fonts ?? []).map((f) => ({ ...f, file: resolve(ws, f.file) })),
  ];
  const faces = fonts.map((f) => {
    if (!existsSync(f.file)) throw new Stop(`font file ${f.file} is missing`);
    copyFileSync(f.file, join(dir, 'assets/fonts', basename(f.file)));
    return `@font-face{font-family:"${f.family}";src:url("assets/fonts/${basename(f.file)}") format("woff2");font-weight:${f.weight ?? 400};${f.stretch ? `font-stretch:${f.stretch};` : ''}font-style:${f.style ?? 'normal'}}`;
  }).join('\n');
  copyFileSync(join(SKILL, 'assets/stage.js'), join(dir, 'assets/stage.js'));

  const cache = {}, media = new Set(), pending = [], notes = [], files = {}, needed = new Set();
  const get = async (id) => {
    if (cache[id]) return cache[id];
    const take = await loadTake(ws, id), idle = film.takes?.[id]?.idle;
    if (take?.screen && idle) {
      const screen = trimIdle(take.screen, idle);
      notes.push(`"${id}": waits longer than ${idle} s are shortened (${round(take.duration, 1)} s to ${round(screen.duration, 1)} s)`);
      Object.assign(take, { screen, marks: screen.marks, duration: screen.duration });
    }
    return (cache[id] = take ?? { missing: true, id });
  };
  const still = (take, t) => { // the exact frame a shot starts or ends on
    const name = `assets/${take.id}-${Math.round(t * 1000)}.png`;
    if (!media.has(name)) {
      media.add(name);
      if (!existsSync(join(dir, name)) || previous.takes !== takesPrint(ws)) ffmpeg(['-ss', String(Math.max(0, Math.min(t, take.duration - 0.034))), '-i', join(take.dir, take.file), '-vf', 'scale=in_color_matrix=bt709:in_range=tv,format=rgb24,setparams=color_primaries=unknown:color_trc=unknown', '-frames:v', '1', join(dir, name)]); // no gamma tag, or Chrome shifts the colours
    }
    return name;
  };
  const bring = (take, file) => { const name = `assets/${take.id}${file.slice(file.lastIndexOf('.'))}`; if (!media.has(name)) { media.add(name); copyFileSync(join(take.dir, file), join(dir, name)); } return name; };

  let clock = 0;
  const hosts = [], emitted = {}, cues = [];
  for (const [n, s] of scenes.entries()) {
    const next = scenes[n + 1];
    const enterOf = (x) => (!x?.enter || x.enter === 'cut' ? null : { type: x.enter, over: 0.5, from: 'right', ...(typeof x.enter === 'object' ? x.enter : {}) });
    const enter = enterOf(s), leaving = enterOf(next);
    if (enter && !['push', 'wipe', 'iris', 'fade'].includes(enter.type)) throw new Stop(`scene "${s.id}": enter "${enter.type}" is unknown`, 'Use cut, push, wipe, iris or fade.');
    const slot = round(s.duration + (leaving?.over ?? 0));
    const plates = [], html = [];
    const shots = s.shots ?? (s.shot ? [s.shot] : []);
    for (const [i, shot] of shots.entries()) {
      const where = Array.isArray(shot.place) ? shot.place : PLACES[(shape === 'vertical' && { left: 'top', right: 'bottom' }[shot.place]) || (shot.place ?? 'full')];
      if (!where) throw new Stop(`scene "${s.id}": place "${shot.place}" is unknown`);
      const box = [where[0] * W, where[1] * H, where[2] * W, where[3] * H].map((v) => Math.round(v));
      const css = `left:${box[0]}px;top:${box[1]}px;width:${box[2]}px;height:${box[3]}px;`;
      const take = await get(shot.take);
      if (take.missing) {
        pending.push({ scene: s.id, take: shot.take });
        html.push(`<div class="lplate lslate" data-plate="${i}" style="${css}"><div class="lw"></div><p><b>Pending capture</b><br>${esc(shot.take)}</p></div>`);
        plates.push({ kind: 'slate', box, from: 0, to: 0, delay: 0, speed: 1, camera: [{ at: 0, s: 1, x: 0, y: 0 }], keep: [], markSpecs: [], track: [], cursor: 0 });
        continue;
      }
      needed.add(take.id);
      const from = moment(take, shot.from, 0), to = moment(take, shot.to, take.duration), speed = shot.speed ?? 1, show = shot.at ?? 0, gone = shot.until ?? slot + 1, delay = shot.delay ?? show;
      if (to < from) throw new Stop(`scene "${s.id}": the shot ends before it starts`);
      if (speed !== 1) notes.push(`${s.id}: "${take.id}" plays at ${speed}x`);
      const when = (t) => Math.min(to, Math.max(from, from + (t - delay) * speed));
      const camera = (shot.camera ?? [{ on: 'screen' }]).map((k) => ({ at: k.at ?? 0, over: k.over ?? 0.9, ease: k.ease ?? 'inOut', ...solveView(take, box, k, regionAt(take, k.on ?? 'screen', k.seenAt !== undefined ? moment(take, k.seenAt) : when((k.at ?? 0) + (k.over ?? 0.9)))) }));
      camera[0].at = 0;
      for (const k of (shot.camera ?? []).slice(1)) if ((k.over ?? 0.9) <= 2) cues.push({ t: round(clock + (k.at ?? 0)), type: 'move', over: k.over ?? 0.9 });
      for (const m of shot.marks ?? []) cues.push({ t: round(clock + (m.at ?? 0)), type: 'mark' });
      if (take.screen) for (const c of beatsOfScreen(take.screen)) { const t = delay + (c.t - from) / speed; if (c.t >= from && c.t <= to && t >= show && t < Math.min(gone, s.duration)) cues.push({ t: round(clock + t), type: c.type }); }
      const last = Math.min(slot, gone);
      const density = take.kind === 'terminal' ? Infinity : take.kind === 'page' ? (readJson(join(take.dir, 'page.json')).scale ?? 1) : 1;
      const deepest = Math.max(...camera.map((k) => k.s));
      if (deepest > density * 1.35) notes.push(`${s.id}: the camera goes ${round(deepest / density, 1)}x past the footage's own pixels; it will look soft`);
      const lastCam = (shot.camera ?? []).at(-1);
      const keep = (shot.keep === false ? [] : [].concat(shot.keep ?? { on: lastCam?.on ?? 'screen' })).map((k) => (typeof k === 'string' || Array.isArray(k) ? { on: k } : k)).flatMap((k) => {
        const kFrom = Math.max(show, k.from ?? (lastCam?.at ? lastCam.at + (lastCam.over ?? 0.9) : 0));
        const until = Math.min(k.until ?? s.duration, gone), parts = [{ on: k.on, from: kFrom, until, box: regionAt(take, k.on, when(kFrom)) }];
        for (let t = kFrom + 0.25; t < until; t += 0.25) { // output grows and things move: follow the region, do not trust its first shape
          let b;
          try { b = regionAt(take, k.on, when(t)); } catch { break; }
          const p = parts.at(-1);
          if (b.some((v, i) => Math.abs(v - p.box[i]) > 1)) { p.until = round(t); parts.push({ on: k.on, from: round(t), until, box: b }); }
        }
        return parts;
      });
      const markSpecs = (shot.marks ?? []).map((m) => ({ type: m.type ?? 'circle', at: m.at ?? 0, over: m.over ?? 0.5, until: m.until ?? slot + 1, strength: m.strength ?? 0.72, box: regionAt(take, m.on, when(m.at ?? 0)) }));
      const [tw, th] = take.size;
      let inner = '';
      if (take.kind === 'terminal') {
        const js = `assets/${take.id}.take.js`;
        if (!media.has(js)) { media.add(js); write(join(dir, js), `Launch.takes[${JSON.stringify(take.id)}]=${jsonForScript({ cols: take.screen.cols, rows: take.screen.rows, cell: CELL, frames: take.screen.frames })};\n`); }
      } else if (take.kind === 'still') inner = `<img class="lfoot" src="${bring(take, take.file)}" alt="">`;
      else {
        const src = bring(take, take.file), length = round(Math.min(last - delay, (to - from) / speed));
        inner = `<img class="lfoot ls" src="${still(take, from)}" alt="">`
          + (length > 0.02 ? `<video class="lfoot clip" id="${s.id}-v${i}" src="${src}" muted playsinline data-start="${delay}" data-duration="${length}" data-media-start="${round(from)}"${speed !== 1 ? ` data-playback-rate="${speed}"` : ''} data-track-index="${i}"></video>` : '')
          + `<img class="lfoot ls" src="${still(take, to)}" alt="" style="opacity:0">`;
      }
      if (shot.insert) { // another take playing inside this one, where the page really has a player
        const src = await get(shot.insert.take);
        if (src.missing) pending.push({ scene: s.id, take: shot.insert.take });
        else {
          needed.add(src.id);
          const b = regionAt(take, shot.insert.into, when(0)), pos = `left:${b[0]}px;top:${b[1]}px;width:${b[2]}px;height:${b[3]}px;object-fit:cover`;
          const file = bring(src, src.file), img = (t) => `<img class="lfoot" src="${still(src, t)}" alt="" style="${pos}">`;
          let at = shot.insert.delay ?? 0, inFrom = moment(src, shot.insert.from, 0), k = 0, clips = '';
          inner += img(shot.insert.loop ? inFrom : src.duration); // under the clips: the frame to rest on
          if (at > 0) clips += img(inFrom);
          do {
            const len = round(Math.min(slot - at, src.duration - inFrom));
            if (len > 0.02) clips += `<video class="lfoot clip" id="${s.id}-i${i}-${k}" src="${file}" muted playsinline data-start="${round(at)}" data-duration="${len}" data-media-start="${round(inFrom)}" data-track-index="${i * 2 + 5 + (k % 2)}" style="${pos}"></video>`;
            at += len; inFrom = 0; k++;
          } while (shot.insert.loop && at < slot - 0.02 && k < 20);
          inner += clips;
          notes.push(`${s.id}: "${src.id}" is placed into the player on "${take.id}"`);
        }
      }
      const marks = markSpecs.map((m, k) => (m.type === 'spot'
        ? `<div class="lm" style="position:absolute;left:${m.box[0] - 4}px;top:${m.box[1] - 2}px;width:${m.box[2] + 8}px;height:${m.box[3] + 4}px;box-shadow:0 0 0 6000px ${look.spot ?? look.ground};opacity:0"></div>`
        : `<svg class="lm" width="1" height="1"><path d="${markPath(m.type, m.box, k + 1)}" pathLength="1" stroke="${look.mark ?? look.accent}" stroke-width="${look.markWidth ?? 7}"/></svg>`)).join('');
      const track = shot.pointer === false ? [] : take.pointer;
      const pointer = track.length ? '<div class="lq"></div><svg class="lp" width="24" height="24" viewBox="0 0 24 24"><path d="M1 1l6.6 19 3.5-7.8L19 8.7z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>' : '';
      html.push(`<div class="lplate" data-plate="${i}" style="${css}background:${take.kind === 'terminal' ? term.bg : shot.ground ?? s.ground ?? look.ground};${shot.style ?? ''}"><div class="lw${take.kind === 'terminal' ? ' lterm' : ''}" data-layout-ignore data-layout-allow-overflow style="width:${tw}px;height:${th}px">${inner}${marks}${pointer}</div></div>`);
      plates.push({ kind: take.kind, take: take.id, box, show, gone, from, to, delay, speed, camera, keep, markSpecs: markSpecs.map(({ box: _, ...m }) => m), track, cursor: shot.cursorSize ?? (shape === 'wide' ? 58 : 52), ...(take.kind === 'terminal' ? { term } : {}) });
    }

    const texts = (s.text ? [].concat(s.text) : []).map((x, i) => {
      const o = typeof x === 'string' ? { text: x } : x;
      const id = o.id ?? `${s.id}-text-${i + 1}`;
      const size = typeof o.size === 'number' ? o.size : SIZES[shape][o.size ?? 'l'];
      if (!size) throw new Stop(`scene "${s.id}": text size "${o.size}" is unknown`, 'Use xl, l, m, s or a number of pixels.');
      const lines = String(o.text).split('\n').map((l) => `<span class="ll"><span class="li">${esc(l)}</span></span>`).join('');
      html.push(`<div class="lt" id="${id}" data-text="${id}" style="font-size:${size}px;${textPlace(o.place ?? 'bottom-left', Math.round((o.margin ?? look.margin) * Math.min(W, H) * (shape === 'wide' ? 1.6 : 1.2)), look.safe?.map((v) => Math.round(v * H)))};width:${Math.round((o.width ?? 0.88) * W)}px;color:${o.color ?? s.ink ?? look.ink};${o.style ?? ''}">${lines}</div>`);
      if (o.at > 0.6) cues.push({ t: round(clock + o.at), type: 'text' });
      return { id, at: o.at ?? 0.15, until: o.until ?? slot + 1, over: o.over ?? 0.55, motion: o.motion ?? look.motion };
    });
    for (const t of [].concat(s.hits ?? [])) cues.push({ t: round(clock + t), type: 'hit' });
    let customCode = '';
    if (s.custom) {
      const p = resolve(ws, s.custom);
      if (relative(ws, p).startsWith('..') || !existsSync(p)) throw new Stop(`scene "${s.id}": ${s.custom} is not in the workspace`);
      customCode = readFileSync(p, 'utf8');
      for (const m of customCode.matchAll(/assets\/([\w./-]+)/g)) { const f = join(ws, 'assets', m[1]); if (existsSync(f)) { mkdirSync(join(dir, 'assets', m[1], '..'), { recursive: true }); copyFileSync(f, join(dir, 'assets', m[1])); } }
    }
    const spec = { start: round(clock), duration: s.duration, slot, enter, exit: leaving?.type === 'push' ? leaving : null, plates, texts };
    const body = `<template>
<!-- Scene "${s.id}". Generated by launch from film.json. Edit the words and styles here if you like: launch keeps hand-edited scenes. -->
<style>
${faces}
#root{position:absolute;inset:0;overflow:hidden}
.lscene{position:absolute;inset:0;overflow:hidden;font-family:"${look.display}",sans-serif;font-weight:${look.weight};font-kerning:normal}
.lplate{position:absolute;overflow:hidden}.lw{position:absolute;left:0;top:0;transform-origin:0 0}
.lterm{font:${term.weight} ${CELL.font}px/${CELL.h}px "Commit Mono",monospace;color:${term.fg};font-variant-ligatures:none}
.lfoot{position:absolute;left:0;top:0;width:100%;height:100%}.lm{position:absolute;left:0;top:0;overflow:visible}
.lm path{fill:none;stroke-dasharray:1 2;stroke-dashoffset:1;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round}
.lp,.lq{position:absolute;left:0;top:0;transform-origin:0 0;overflow:visible}.lq{width:0;height:0}.lq::before{content:"";position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:${look.accent};opacity:.55}
.lt{position:absolute;line-height:${look.leading ?? 1};letter-spacing:${look.tracking ?? '-0.015em'};text-wrap:balance;transform:translate(var(--tx,0),var(--ty,0))}
.ll{display:block;overflow:hidden;padding:.12em .08em .16em;margin:-.12em -.08em -.16em}.li{display:block}
.lslate{color:${look.ink};display:grid;place-items:center;text-align:center;font:500 44px/1.4 "Archivo",sans-serif;outline:12px dashed ${look.accent};outline-offset:-40px}.lslate b{font-size:84px}
${look.css ?? ''}
${s.css ?? ''}
</style>
<div id="root" data-composition-id="${s.id}" data-width="${W}" data-height="${H}" data-no-timeline>
<div class="lscene ${shape}" data-launch-scene="${s.id}" style="background:${s.ground ?? look.ground};color:${s.ink ?? look.ink}">
${html.join('\n')}
${customCode}
</div>
</div>
<script>Launch.scene(${JSON.stringify(s.id)}, ${jsonForScript(spec)});</script>
</template>
`;
    emitted[`compositions/${s.id}.html`] = body;
    hosts.push(`<div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${round(clock)}" data-duration="${slot}" data-track-index="${n % 2}" data-track-kind="graphics" data-width="${W}" data-height="${H}" data-no-timeline style="z-index:${n + 1}"></div>`);
    clock = round(clock + s.duration);
  }
  const total = clock;
  const scripts = [...media].filter((m) => m.endsWith('.take.js')).map((m) => `<script src="${m}"></script>`).join('\n');
  emitted['index.html'] = `<!doctype html>
<html lang="${film.lang ?? 'en'}">
<head>
<meta charset="utf-8">
<title>${esc(film.title ?? 'Launch film')}</title>
<style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${look.ground}}
#film{position:relative;width:${W}px;height:${H}px;overflow:hidden}
#film>div{position:absolute;inset:0}
</style>
<script src="assets/stage.js"></script>
${scripts}
</head>
<body>
<div id="film" data-composition-id="main" data-start="0" data-duration="${total}" data-fps="${fps}" data-width="${W}" data-height="${H}" data-no-timeline>
${hosts.join('\n')}
</div>
</body>
</html>
`;
  emitted['hyperframes.json'] = JSON.stringify({ $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' } }, null, 2) + '\n';
  emitted['package.json'] = JSON.stringify({ name: `launch-cut-${format}`, private: true, type: 'module', scripts: { preview: `npx --yes hyperframes@${hyperframesVersion()} preview`, render: `npx --yes hyperframes@${hyperframesVersion()} render --fps ${fps} -o out.mp4` } }, null, 2) + '\n';
  const kept = [];
  for (const [f, body] of Object.entries(emitted)) {
    if (!force && edited.includes(f) && f.startsWith('compositions/')) { kept.push(f); files[f] = previous.files[f]; continue; }
    write(join(dir, f), body);
    files[f] = sha(body);
  }
  for (const f of Object.keys(previous.files)) if (!(f in files) && !edited.includes(f)) rmSync(join(dir, f), { force: true });
  const result = { format, size: [W, H], fps, duration: total, takes: takesPrint(ws), uses: [...needed], pending, notes, kept, scenes: scenes.map((s) => ({ id: s.id, duration: s.duration, feel: s.feel })), cues, files };
  writeJson(manifestPath, result);
  return { ...result, dir, film, specs: scenes };
}
