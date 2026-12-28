// The camera report: what was filmed, from which revision, and which take backs each line.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { claims } from './claims.mjs';
import { ledger, loadTake, takesPrint } from './takes.mjs';
import { esc, ffmpeg, hyperframesVersion, probe, readJson, round, shaFile, SKILL, VERSION, write, writeJson } from './util.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { openBrowser } from './util.mjs';
import { CELL, screenAt } from './terminal.mjs';

export async function report(ws, verdict) {
  const film = readJson(join(ws, 'film.json')), rows = await claims(ws), book = ledger(ws);
  const takes = [];
  for (const id of Object.keys(book)) takes.push(await loadTake(ws, id));
  const outputs = ['launch.mp4', 'launch-vertical.mp4', 'launch-loop.mp4', 'launch-loop.webp', 'launch-cover.png', 'launch-vertical-cover.png', 'animatic.mp4'].map((f) => join(ws, 'out', f)).filter(existsSync)
    .map((p) => ({ file: basename(p), sha256: shaFile(p), ...(p.endsWith('.mp4') ? { duration: round(probe(p).duration, 2), size: `${probe(p).width} x ${probe(p).height}` } : {}) }));
  const data = {
    title: film.title, promise: film.promise, made: new Date().toISOString(), tools: { launch: VERSION, hyperframes: hyperframesVersion() }, takesFingerprint: takesPrint(ws), verdict: verdict?.verdict ?? null,
    claims: rows, outputs, music: !film.music || film.music === 'none' ? null : typeof film.music === 'string' ? { mood: film.music } : film.music,
    takes: takes.map((t) => ({ id: t.id, kind: t.kind, source: t.meta.source, filmed: t.meta.filmed, revision: t.meta.revision ?? null, commands: t.meta.commands ?? [], opened: t.meta.opened, exitCodes: t.meta.exitCodes, network: t.meta.network, duration: t.duration, by: t.meta.by, licence: t.meta.licence, note: t.meta.note, files: book[t.id].files })),
  };
  writeJson(join(ws, 'report.json'), data);
  const thumbs = await thumbnails(takes);
  write(join(ws, 'report.html'), page(data, thumbs));
  return data;
}

async function thumbnails(takes) {
  const tmp = mkdtempSync(join(tmpdir(), 'launch-thumbs-')), out = {};
  const b = await openBrowser({ width: 640, height: 360, scale: 1.5 });
  try {
    const p = await b.newPage();
    for (const t of takes) {
      const f = join(tmp, `${t.id}.jpg`);
      if (t.screen) {
        const { text } = screenAt(t.screen, t.duration), [w, h] = t.size, s = Math.min(640 / w, 360 / h);
        await p.setContent(`<body style="margin:0;background:#17181f;color:#eceef2"><pre style="margin:0;padding:${CELL.pad}px;font:${CELL.font}px/${CELL.h}px monospace;transform-origin:0 0;transform:scale(${s})">${esc(text.join('\n'))}</pre>`);
        await p.screenshot({ path: f, type: 'jpeg', quality: 80 });
      } else ffmpeg(['-i', join(t.dir, t.still ?? t.file), '-vf', 'scale=960:-2', '-frames:v', '1', '-q:v', '4', f]);
      out[t.id] = `data:image/jpeg;base64,${readFileSync(f).toString('base64')}`;
    }
  } finally { await b.close(); rmSync(tmp, { recursive: true, force: true }); }
  return out;
}

const STATUS = { proved: 'Proved', seen: 'Seen by a person', voice: 'Narration', pending: 'Not filmed', false: 'Not true', unproved: 'No proof' };
function page(d, thumbs) {
  const font = readFileSync(join(SKILL, 'assets/archivo-variable.woff2')).toString('base64'), mono = readFileSync(join(SKILL, 'assets/commit-mono-400.woff2')).toString('base64');
  const ring = '<svg class="ring" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path d="M30 5C58-1 95 6 97 28 99 50 66 58 42 57 16 56 1 45 3 27 5 11 30 3 56 5 64 5.600 70 7 75 9"/></svg>';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Camera report: ${esc(d.title ?? '')}</title>
<style>
@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-stretch:62% 125%}
@font-face{font-family:"Commit Mono";src:url(data:font/woff2;base64,${mono}) format("woff2")}
:root{--sheet:#ffdf6b;--carbon:#2a2387;--pale:#fff0b3;--pencil:#e0287d}
*{box-sizing:border-box}body{margin:0;background:var(--sheet);color:var(--carbon);font:450 17px/1.45 Archivo,sans-serif}
main{max-width:1120px;margin:auto;padding:56px 32px 80px}
h1{font-size:clamp(38px,6vw,76px);font-weight:800;font-stretch:112%;line-height:.98;letter-spacing:-.03em;margin:0 0 14px;text-wrap:balance}
h2{font-size:27px;font-weight:750;font-stretch:108%;letter-spacing:-.01em;margin:56px 0 10px}
p{max-width:64ch;margin:0 0 12px}.big{font-size:21px}
code,pre{font-family:"Commit Mono",monospace;font-size:.88em}pre{background:var(--carbon);color:var(--pale);padding:14px 18px;overflow:auto;margin:10px 0}
table{width:100%;border-collapse:collapse}th{text-align:left;font-weight:650}td,th{padding:10px 14px 10px 0;border-top:2px solid var(--carbon);vertical-align:top}
.st{white-space:nowrap;font-weight:700}.bad{color:#b3003c}
.take{display:grid;grid-template-columns:minmax(0,420px) minmax(0,1fr);gap:28px;padding:26px 0;border-top:2px solid var(--carbon)}
.take h3{position:relative;display:inline-block;font-size:30px;font-weight:800;font-stretch:112%;margin:0 0 10px;padding:4px 14px 6px 10px;margin-left:-10px}
.ring{position:absolute;inset:-6px -10px;width:calc(100% + 20px);height:calc(100% + 12px);overflow:visible}.ring path{fill:none;stroke:var(--pencil);stroke-width:4;vector-effect:non-scaling-stroke;stroke-linecap:round}
.take img{width:100%;display:block}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 18px;margin:0}dt{font-weight:650}dd{margin:0;overflow-wrap:anywhere}
@media(max-width:720px){.take{grid-template-columns:1fr}td,th{display:block;border:0;padding:2px 0}tr{display:block;border-top:2px solid var(--carbon);padding:10px 0}thead{display:none}}
</style><main>
<h1>${esc(d.title ?? 'Launch film')}</h1>
<p class="big">${esc(d.promise ?? '')}</p>
<p>This sheet says where every picture and every sentence in the film came from. ${d.verdict === 'true' ? 'The demo was run again and the film is still true.' : d.verdict === 'drifted' ? 'The demo was run again. Every sentence still holds, but some output looks different now.' : d.verdict === 'stale' ? '<b class="bad">The demo was run again and the film is no longer true.</b>' : 'Run <code>launch verify</code> to check it against the project as it is now.'}</p>
<h2>What the film says</h2>
<table><thead><tr><th>On screen</th><th>Status</th><th>Evidence</th></tr></thead><tbody>
${d.claims.map((c) => `<tr><td>${esc(c.text)}</td><td class="st${['false', 'unproved', 'pending'].includes(c.status) ? ' bad' : ''}">${STATUS[c.status]}</td><td>${c.evidence ? `<code>${esc(c.evidence)}</code>${c.take ? ` in take ${esc(c.take)}` : ''}` : esc(c.status === 'voice' ? 'Claims nothing about the product' : c.why ?? '')}</td></tr>`).join('\n')}
</tbody></table>
<h2>What was filmed</h2>
${d.takes.length ? '' : '<p>Nothing yet. <code>BLOCKED.md</code> says what is missing, if filming stopped.</p>'}${d.takes.map((t) => `<section class="take"><img src="${thumbs[t.id]}" alt="Last frame of take ${esc(t.id)}"><div><h3 id="take-${esc(t.id)}">${ring}${esc(t.id)}</h3><dl>
<dt>Source</dt><dd>${t.source === 'captured' ? 'Filmed by Launch from a real run' : `Supplied by ${esc(t.by ?? 'the user')}. Launch did not see it run`}</dd>
${t.commands.length ? `<dt>Ran</dt><dd>${t.commands.map((c) => `<code>${esc(c)}</code>`).join('<br>')}</dd>` : ''}${t.opened ? `<dt>Opened</dt><dd><code>${esc(t.opened)}</code></dd>` : ''}
${t.exitCodes?.length ? `<dt>Exit codes</dt><dd>${t.exitCodes.join(', ')}</dd>` : ''}<dt>Length</dt><dd>${round(t.duration, 1)} s</dd>
${t.revision ? `<dt>Revision</dt><dd><code>${t.revision.commit ? esc(t.revision.commit.slice(0, 12)) + (t.revision.dirty ? ' with uncommitted changes' : '') : 'not under version control'}</code><br>contents <code>${esc(t.revision.content.slice(0, 12))}</code></dd>` : ''}
${t.network ? `<dt>Network</dt><dd>${esc(t.network)}</dd>` : ''}${t.licence ? `<dt>Rights</dt><dd>${esc(t.licence)}</dd>` : ''}
<dt>Sealed as</dt><dd>${Object.entries(t.files).filter(([f]) => f !== 'take.json').map(([f, h]) => `<code>${esc(f)} ${h.slice(0, 16)}</code>`).join('<br>')}</dd></dl></div></section>`).join('\n')}
<h2>What came out</h2>
<table><tbody>${d.outputs.map((o) => `<tr><td><code>${esc(o.file)}</code></td><td>${o.duration ? `${o.duration} s, ${o.size}` : ''}</td><td><code>${o.sha256.slice(0, 16)}</code></td></tr>`).join('')}</tbody></table>
${d.music ? `<p>Music: ${d.music.file ? `<code>${esc(d.music.file)}</code>, supplied. Rights: ${esc(d.music.licence ?? 'not stated')}` : `“${esc(d.music.mood)}”, composed by Launch for this film. No samples and no recordings`}.</p>` : ''}
<h2>Make it again</h2>
<pre>launch verify                 # run the demo again, compare
launch render --format all    # same takes, new files
launch shoot --retake all     # new takes</pre>
<p>Launch ${esc(d.tools.launch)}, HyperFrames ${esc(d.tools.hyperframes)}. Takes fingerprint <code>${d.takesFingerprint}</code>. Written ${d.made.slice(0, 10)}.</p>
</main></html>
`;
}
