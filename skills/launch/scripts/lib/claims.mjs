// Every line on screen is one of: proved by a take, seen in supplied footage, or the narrator's voice.
import { readJson, toRegex } from './util.mjs';
import { join } from 'node:path';
import { scenesOf } from './cut.mjs';
import { loadTake } from './takes.mjs';

export async function claims(ws, load = (id) => loadTake(ws, id)) {
  const film = readJson(join(ws, 'film.json'));
  const scenes = [...scenesOf(film, 'wide'), ...(film.loop ? scenesOf(film, 'loop') : [])];
  const out = [], cache = {}, seen = new Set();
  for (const s of scenes) for (const x of [].concat(s.text ?? [])) {
    const t = typeof x === 'string' ? { text: x } : x;
    const text = t.text.replace(/\s*\n\s*/g, ' ');
    const key = text + JSON.stringify(t.proof ?? t.voice ?? null);
    if (seen.has(key)) continue;
    seen.add(key);
    const row = { scene: s.id, text };
    if (t.proof) {
      const { take: id, match, missing, seen: eye } = t.proof;
      const take = (cache[id] ??= await load(id) ?? 'missing');
      row.take = id;
      if (match) row.match = match;
      if (take === 'missing') Object.assign(row, { status: 'pending', why: `take "${id}" is not filmed` });
      else if (match) {
        const hit = take.lines.find((l) => toRegex(match).test(l));
        Object.assign(row, hit ? { status: 'proved', evidence: hit.trim().slice(0, 200) } : { status: 'false', why: `nothing in take "${id}" matches ${match}` });
      } else if (missing) { // true because something is not there
        const hit = take.lines.find((l) => toRegex(missing).test(l));
        Object.assign(row, hit ? { status: 'false', why: `take "${id}" does show ${missing}: ${hit.trim().slice(0, 120)}` } : { status: 'proved', evidence: `take "${id}" never shows ${missing}` });
      } else if (eye) Object.assign(row, { status: 'seen', evidence: eye });
      else Object.assign(row, { status: 'unproved', why: 'proof needs "match" (text in the take) or "seen" (what a person can see in it)' });
    } else if (t.voice) Object.assign(row, t.voice !== 'label' && /\d|\b(?:fastest|best|only|first|never|always|every|guarantee[ds]?|zero)\b/i.test(text) ? { status: 'voice', why: 'reads like a claim; give it proof or make sure it is one no one would check' } : { status: 'voice' });
    else Object.assign(row, { status: 'unproved', why: 'add "proof", or "voice": true if it claims nothing' });
    out.push(row);
  }
  return out;
}
