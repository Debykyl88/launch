// Shows examples/ridge/README.md as a page: its own words, its own picture, plain styling.
// Not a copy of GitHub. Handles only the Markdown that file uses.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const src = new URL('../examples/ridge/', import.meta.url), out = new URL('../readme-page/', import.meta.url);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
mkdirSync(out, { recursive: true });
const html = readFileSync(new URL('README.md', src), 'utf8').split(/\n{2,}/).map((b) => {
  const image = /^!\[(.*)\]\((.+)\)$/.exec(b.trim());
  if (image) { copyFileSync(new URL(image[2], src), new URL('film.webp', out)); return `<img id="film" src="film.webp" alt="${esc(image[1])}">`; }
  if (b.startsWith('# ')) return `<h1>${inline(b.slice(2))}</h1>`;
  const code = /^```\w*\n([\s\S]*?)\n```/.exec(b);
  return code ? `<pre>${esc(code[1])}</pre>` : `<p>${inline(b.trim())}</p>`;
}).join('\n');
writeFileSync(new URL('index.html', out), `<!doctype html><meta charset="utf-8"><title>ridge/README.md</title><style>
body{margin:0;background:#fff;color:#1c1c22;font:19px/1.55 system-ui,"Liberation Sans",Arial,sans-serif}main{width:800px;margin:44px auto}
h1{font-size:44px;line-height:1;margin:0 0 14px}p{margin:0 0 20px}img{display:block;width:800px;height:450px;margin:0 0 24px}
pre{background:#eeeef3;padding:16px 20px;margin:0 0 20px;font:18px/1.4 "Commit Mono","Liberation Mono",monospace}code{background:#eeeef3;padding:1px 5px;font:.92em "Liberation Mono",monospace}
</style><main>${html}</main>`);
