#!/usr/bin/env node
// ridge: one CSV in, one ridgeline chart out. No dependencies.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export function parse(text) {
  const lines = text.trim().split(/\r?\n/).map((l) => l.split(',').map((c) => c.trim()));
  const [head, ...body] = lines;
  if (!head || head.length < 3 || !body.length) throw new Error('need a header, a name column and at least two value columns');
  const rows = body.map((cells, i) => {
    const values = cells.slice(1).map(Number);
    if (values.length !== head.length - 1 || values.some((v) => !Number.isFinite(v))) {
      throw new Error(`row ${i + 2} ("${cells[0]}") needs ${head.length - 1} numbers`);
    }
    return { name: cells[0], values };
  });
  return { columns: head.slice(1), rows };
}

function correlation(a, b) {
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export const peak = (row) => row.values.indexOf(Math.max(...row.values));

/** The row whose shape agrees least with all the others. */
export function oddOneOut(rows) {
  if (rows.length < 3) return null;
  const score = (r) => rows.reduce((s, o) => (o === r ? s : s + correlation(r.values, o.values)), 0) / (rows.length - 1);
  return rows.map((row) => ({ row, score: score(row) })).sort((a, b) => a.score - b.score)[0].row;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function chart({ columns, rows }, { title = 'ridge', odd = oddOneOut(rows) } = {}) {
  const W = 1280, H = 720, left = 196, right = 48, top = 118, bottom = 56;
  const max = Math.max(...rows.flatMap((r) => r.values));
  const step = (H - top - bottom) / rows.length;
  const lift = step * 2.7;
  const x = (i) => left + (i / (columns.length - 1)) * (W - left - right);
  const base = (r) => top + step * (r + 1);
  // Monotone cubic (Fritsch-Carlson): smooth, and it never overshoots a value in the file.
  const curve = (values, r) => {
    const p = values.map((v, i) => [x(i), base(r) - (v / max) * lift]);
    const dx = p[1][0] - p[0][0];
    const slope = p.slice(1).map((q, i) => (q[1] - p[i][1]) / dx);
    const tangent = p.map((_, i) => {
      const a = slope[i - 1], b = slope[i];
      if (a === undefined || b === undefined) return a ?? b;
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    });
    const n = (v) => v.toFixed(1);
    return p.slice(1).reduce((d, q, i) => d
      + `C${n(p[i][0] + dx / 3)},${n(p[i][1] + (tangent[i] * dx) / 3)} ${n(q[0] - dx / 3)},${n(q[1] - (tangent[i + 1] * dx) / 3)} ${n(q[0])},${n(q[1])}`,
      `M${n(p[0][0])},${n(p[0][1])}`);
  };
  const font = readFileSync(new URL('font/barlow-600.woff2', import.meta.url)).toString('base64');
  const ridges = rows.map((row, r) => {
    const line = curve(row.values, r);
    const cls = row === odd ? 'row odd' : 'row';
    return `<g class="${cls}" data-row="${esc(row.name)}" style="--i:${r}">
<g class="rise" style="transform-origin:0 ${base(r).toFixed(1)}px"><path class="body" d="${line}L${x(columns.length - 1)},${base(r).toFixed(1)}L${left},${base(r).toFixed(1)}Z"/><path class="line" d="${line}"/></g>
<text x="${left - 20}" y="${(base(r) - 4).toFixed(1)}" text-anchor="end">${esc(row.name)}</text></g>`;
  }).join('\n');
  const ticks = columns.map((c, i) => (i % 3 ? '' : `<text class="tick" x="${x(i).toFixed(1)}" y="${H - 20}" text-anchor="middle">${esc(c)}</text>`)).join('');
  const table = `<table><thead><tr><th>${['', ...columns].map(esc).join('</th><th>')}</th></tr></thead><tbody>${rows.map((r) => `<tr><th>${esc(r.name)}</th><td>${r.values.join('</td><td>')}</td></tr>`).join('')}</tbody></table>`;
  const data = JSON.stringify({ columns, rows, left, right, W, max, lift, bases: rows.map((_, r) => base(r)) }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>
@font-face{font-family:Barlow;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:600}
:root{--sky:#10263b;--ridge:#8fb0c4;--ink:#e6eef2;--lamp:#ffb52e}
*{box-sizing:border-box}body{margin:0;background:var(--sky);color:var(--ink);font:600 18px Barlow,system-ui,sans-serif}
svg{display:block;width:100vw;height:auto;max-height:100vh}
.title{font-size:34px;fill:var(--ink)}.row text{fill:var(--ridge);font-size:18px;transition:fill .2s}
.body{fill:var(--sky)}.line{fill:none;stroke:var(--ridge);stroke-width:2;stroke-linejoin:round;transition:stroke .2s,stroke-width .2s}
.tick{fill:var(--ridge);font-size:16px}
.rise{animation:rise .9s cubic-bezier(.2,.9,.25,1) both;animation-delay:calc(var(--i)*70ms + .25s)}
@keyframes rise{from{transform:scaleY(0)}}
.odd .line{stroke:var(--lamp);stroke-width:3;animation:lamp .5s 1.9s both}.odd .body{fill:#4a3a1f;animation:lampbody .5s 1.9s both}.odd text{fill:var(--lamp);animation:lamptext .5s 1.9s both}
@keyframes lamp{from{stroke:var(--ridge);stroke-width:2}}@keyframes lampbody{from{fill:var(--sky)}}@keyframes lamptext{from{fill:var(--ridge)}}
.on .line{stroke-width:4;stroke:var(--ink)}.odd.on .line{stroke:var(--lamp)}.on text{fill:var(--ink)}.odd.on text{fill:var(--lamp)}
#tip{opacity:0;transition:opacity .15s;pointer-events:none}#tip.show{opacity:1}#tip rect{fill:var(--ink)}#tip text{fill:var(--sky);font-size:20px}#tip circle{fill:var(--ink);stroke:var(--sky);stroke-width:3}
details{padding:12px 24px}table{border-collapse:collapse;font-size:14px}td,th{padding:2px 6px;text-align:right}
@media (prefers-reduced-motion:reduce){.rise,.odd *{animation:none}}
</style>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}: ridgeline of ${rows.length} rows${odd ? `, ${esc(odd.name)} stands out` : ''}">
<text class="title" x="${left}" y="62">${esc(title)}</text>
${ridges}
${ticks}
<g id="tip"><circle r="7"/><rect rx="6" height="36"/><text y="24"></text></g>
</svg>
<details><summary>Show the numbers</summary>${table}</details>
<script>
const D=${data},svg=document.querySelector('svg'),tip=document.getElementById('tip'),rows=[...document.querySelectorAll('.row')];
svg.addEventListener('pointermove',e=>{
 const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
 const i=Math.max(0,Math.min(D.columns.length-1,Math.round((p.x-D.left)/(D.W-D.left-D.right)*(D.columns.length-1))));
 const y=D.rows.map((r,k)=>D.bases[k]-r.values[i]/D.max*D.lift);
 let k=-1;for(let r=D.rows.length-1;r>=0;r--)if(p.y>=y[r]-6&&p.y<=D.bases[r]+2){k=r;break}
 rows.forEach((g,r)=>g.classList.toggle('on',r===k));tip.classList.toggle('show',k>=0);if(k<0)return;
 const cx=D.left+i/(D.columns.length-1)*(D.W-D.left-D.right),t=tip.querySelector('text');
 t.textContent=D.rows[k].name+' at '+D.columns[i]+': '+D.rows[k].values[i];
 const w=t.getComputedTextLength()+28,side=cx+w+30>D.W?-w-18:18;
 tip.querySelector('circle').setAttribute('cx',cx);tip.querySelector('circle').setAttribute('cy',y[k]);
 tip.querySelector('rect').setAttribute('x',cx+side);tip.querySelector('rect').setAttribute('y',y[k]-18);tip.querySelector('rect').setAttribute('width',w);
 t.setAttribute('x',cx+side+14);t.setAttribute('y',y[k]+7);
});
</script></html>
`;
}

function main([file]) {
  if (!file) { console.error('usage: ridge <file.csv>'); return 2; }
  let data;
  try { data = parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`ridge: ${file}: ${e.message}`); return 1; }
  const out = basename(file).replace(/\.csv$/i, '') + '.html';
  const odd = oddOneOut(data.rows);
  writeFileSync(out, chart(data, { title: basename(file), odd }));
  const paint = (code, s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
  console.log(`\n  ${data.rows.length} rows, ${data.columns.length} columns`);
  if (odd) console.log(`  ${paint('1;33', `${odd.name} does not fit: it peaks at ${data.columns[peak(odd)]}`)}`);
  console.log(`  wrote ${out}\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
