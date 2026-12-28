#!/usr/bin/env node
// Makes a git history to try `launch blame` on: ridge, fourteen commits, and one that quietly changes the answer.
//   node make-history.mjs <empty folder>
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ridge = join(dirname(fileURLToPath(import.meta.url)), '../ridge'), to = resolve(process.argv[2] ?? 'ridge-history');
if (existsSync(to) && readdirSync(to).length) { console.error(`${to} is not empty`); process.exit(1); }
mkdirSync(to, { recursive: true });
cpSync(ridge, to, { recursive: true, filter: (p) => !/ridge\/(?:trams\.html|launch\/(?:out|cut|report|BLOCKED|blame))/.test(p.replaceAll('\\', '/')) });

let day = 2;
const git = (...a) => {
  const when = `2026-11-${String(day).padStart(2, '0')}T10:00:00Z`;
  const r = spawnSync('git', ['-c', 'user.name=ridge', '-c', 'user.email=ridge@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: to, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  if (r.status !== 0) throw new Error(r.stderr);
};
const commit = (message, file, ...edits) => {
  if (file) {
    let s = readFileSync(join(to, file), 'utf8');
    for (const [a, b] of edits) { if (!s.includes(a)) throw new Error(`${message}: "${a}" is not in ${file}`); s = s.replace(a, b); }
    writeFileSync(join(to, file), s);
  }
  git('add', '-A'); git('commit', '-q', '-m', message); day += 2;
};

git('init', '-q', '-b', 'main');
commit('Turn a CSV into a ridgeline chart, and film it');
commit('Say what the numbers are', 'README.md', ['# ridge\n', '# ridge\n\nBoardings per hour, one row per stop.\n']);
commit('Make the title larger', 'ridge.mjs', ['.title{font-size:34px', '.title{font-size:36px']);
commit('Label every fourth hour', 'ridge.mjs', ['i % 3 ?', 'i % 4 ?']);
commit('Soften the grid colour', 'ridge.mjs', ['--ridge:#8fb0c4', '--ridge:#93b3c6']);
commit('Give the tooltip more room', 'ridge.mjs', ['getComputedTextLength()+28', 'getComputedTextLength()+32']);
// The one. It reads like a tidy-up, nothing crashes, and the chart now points at another stop.
commit('Compare peaks instead of every hour, it is faster', 'ridge.mjs',
  ['/** The row whose shape agrees least with all the others. */', 'const top = (r) => Math.max(...r.values);\n\n/** The row furthest from all the others. */'],
  ["const score = (r) => rows.reduce((s, o) => (o === r ? s : s + correlation(r.values, o.values)), 0) / (rows.length - 1);",
    'const score = (r) => -rows.reduce((s, o) => s + Math.abs(top(r) - top(o)), 0);']);
commit('Remove correlation, nothing uses it', 'ridge.mjs', [/function correlation[\s\S]*?\n}\n\n/.exec(readFileSync(join(to, 'ridge.mjs'), 'utf8'))[0], '']);
commit('Round the tooltip corners', 'ridge.mjs', ['rx="6"', 'rx="8"']);
commit('Draw a little faster', 'ridge.mjs', ['*70ms', '*60ms']);
commit('Thicker line on hover', 'ridge.mjs', ['.on .line{stroke-width:4', '.on .line{stroke-width:5']);
commit('Explain the odd row', 'README.md', ['\nBoardings per hour', '\nOne row does not fit. Boardings per hour']);
commit('Pad the table', 'ridge.mjs', ['td,th{padding:2px 6px', 'td,th{padding:3px 8px']);
commit('Point at the table', 'ridge.mjs', ['Show the numbers', 'Show the numbers as a table']);
console.log(`${to}: 14 commits. Next:\n  cd ${to}\n  launch verify\n  launch blame --film`);
