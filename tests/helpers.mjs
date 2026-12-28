import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'skills/launch/scripts/launch.mjs');

/** Runs the CLI the way a person does. */
export const launch = (cwd, ...args) => new Promise((ok) => {
  const child = spawn(process.execPath, [CLI, ...args], { cwd });
  let out = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => ok({ code, out }));
});

export function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'launch-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
/** ridge with its script and no takes, as a stranger would clone it. */
export function freshRidge(t) {
  const dir = join(temp(t), 'ridge');
  cpSync(join(ROOT, 'examples/ridge'), dir, { recursive: true, filter: (p) => !/launch\/(?:takes|out|cut|report)/.test(p) });
  return dir;
}
export function project(t, files) {
  const dir = temp(t);
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), typeof body === 'string' ? body : JSON.stringify(body)); }
  return dir;
}
