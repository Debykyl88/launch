import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { hyperframesVersion, readJson, run, serve, sha, Stop, VERSION, SKILL, write, writeJson } from './util.mjs';
import { repoFiles, revision, contentHash, risksIn } from './scan.mjs';
import { findSecrets } from './secrets.mjs';
import { filmBrowser } from './browser.mjs';
import { screens, transcript } from './terminal.mjs';
import { ledger, loadTake, seal, setAside, takesDir } from './takes.mjs';

const canNoNet = () => platform() === 'linux' && run('sh', ['-c', 'command -v unshare >/dev/null && unshare --map-current-user -n true 2>/dev/null']).status === 0;

export function readDemo(ws) {
  const demo = readJson(join(ws, 'demo.json'));
  if (!demo.takes || !Object.keys(demo.takes).length) throw new Stop('demo.json has no takes', 'Describe at least one: see references/capture.md.');
  for (const [id, t] of Object.entries(demo.takes)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Stop(`"${id}" is not a usable take name`, 'Use lowercase letters, digits and dashes.');
    if (!['terminal', 'page', 'supplied'].includes(t.kind)) throw new Stop(`take "${id}" needs a kind: terminal, page or supplied`);
    if (t.kind === 'page' && !t.open && !t.serve && !t.url) throw new Stop(`take "${id}" needs open (a file), serve (a command and port) or url`);
  }
  return demo;
}

const commandsOf = (demo) => [
  ...(demo.setup ?? []).map((s) => ({ who: 'setup', run: s.run ?? s, network: Boolean(s.network) })),
  ...Object.entries(demo.takes).flatMap(([id, t]) => [
    ...(t.serve ? [{ who: id, run: t.serve.run, network: true }] : []),
    ...(t.kind === 'terminal' ? (t.steps ?? []).filter((s) => s.run ?? s.type).map((s) => ({ who: id, run: s.run ?? s.type, network: Boolean(t.network) })) : []),
  ]),
];

/** What would run, the risky lines in what it touches, and a digest that stands for exactly that. */
export function planShoot(ws) {
  const demo = readDemo(ws);
  const repo = resolve(ws, demo.repo ?? '..');
  const commands = commandsOf(demo);
  const files = repoFiles(repo, ws);
  const said = commands.map((c) => c.run).join('\n');
  const manifests = ['package.json', 'pyproject.toml', 'setup.py', 'Makefile', 'Cargo.toml', 'build.rs'].filter((f) => files.includes(f));
  let scripts = '';
  if (files.includes('package.json')) try { scripts = Object.values(JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts ?? {}).join('\n'); } catch { /* scan reports it */ }
  const named = files.filter((f) => said.includes(f) || (/\bnpm\b|\byarn\b|\bpnpm\b|\bbun\b/.test(said) && scripts.includes(f)));
  const read = [...new Set([...manifests, ...named])].filter((f) => !/\.(csv|png|jpe?g|gif|mp4|webp)$/i.test(f));
  const risks = read.flatMap((f) => risksIn(f, readFileSync(join(repo, f), 'utf8')));
  risks.unshift(...risksIn('demo.json', said));
  const digest = sha(JSON.stringify([demo.setup, demo.takes, demo.include, read.map((f) => [f, sha(readFileSync(join(repo, f)))])])).slice(0, 12);
  return { ws, demo, repo, commands, read, risks, digest, isolated: canNoNet() };
}

export function printPlan(p) {
  const l = ['This would run, in a throwaway copy of the repository:'];
  if (!p.commands.length) l.push('  nothing: every take opens a file or a page');
  for (const c of p.commands) l.push(`  ${c.who.padEnd(10)} ${c.run}${c.network ? '   (network on)' : ''}`);
  l.push('', 'Read these files first; they are what runs:', ...(p.read.length ? p.read.map((f) => `  ${f}`) : ['  none']));
  l.push('', p.risks.length ? 'Lines to look at:' : 'No line in them matches a known risk.', ...p.risks.map((r) => `  ${r.at}  ${r.why}\n      ${r.line}`));
  l.push('', `Your environment variables and home folder are not passed on. Network: ${p.isolated ? 'cut off, except where marked' : 'NOT cut off on this machine (needs Linux with user namespaces)'}.`,
    'This keeps accidents small. It is not a security boundary: use a container or VM for code you do not trust.', '', `To film exactly this:  launch shoot --approve ${p.digest}`);
  return l.join('\n');
}

function sandbox(p) {
  const root = mkdtempSync(join(tmpdir(), 'launch-set-'));
  const work = join(root, 'repo'), home = join(root, 'home');
  const bin = join(root, 'bin'); // on PATH: "setup" may put programs here
  mkdirSync(home); mkdirSync(work); mkdirSync(bin);
  for (const f of repoFiles(p.repo, p.ws)) { mkdirSync(dirname(join(work, f)), { recursive: true }); copyFileSync(join(p.repo, f), join(work, f)); }
  for (const extra of p.demo.include ?? []) {
    const root = p.demo.includeFrom ?? p.repo, from = resolve(root, extra);
    if (!from.startsWith(root + '/') || !existsSync(from)) throw new Stop(`include: ${extra} is not in the repository`);
    cpSync(from, join(work, extra), { recursive: true, verbatimSymlinks: true });
  }
  const env = { PATH: `${bin}:${process.env.PATH}`, LAUNCH_BIN: bin, HOME: home, TMPDIR: root, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TERM: 'xterm-256color', COLORTERM: 'truecolor', TZ: 'UTC', USER: 'demo', LOGNAME: 'demo', npm_config_update_notifier: 'false', npm_config_fund: 'false', BASH_SILENCE_DEPRECATION_WARNING: '1', ...p.demo.env };
  if (process.env.LAUNCH_CHROME) env.LAUNCH_CHROME = process.env.LAUNCH_CHROME;
  for (const k of ['SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']) if (process.env[k] && (p.demo.setup ?? []).some((s) => s.network)) env[k] ??= process.env[k];
  return { root, work, home, env, close: () => rmSync(root, { recursive: true, force: true }) };
}

const NO_NET = ['unshare', '--map-current-user', '-n', '--'];

const CLUES = [
  [/Cannot find (?:package|module) '([^']+)'/, (m) => [`the module "${m[1]}" is not installed`, 'Add the install command to "setup" in demo.json (with "network": true if it downloads).']],
  [/ModuleNotFoundError: No module named '([^']+)'/, (m) => [`the Python module "${m[1]}" is not installed`, 'Add the install command to "setup" in demo.json (with "network": true if it downloads).']],
  [/(?:Missing|missing|required|undefined).{0,40}\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b|\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b.{0,40}(?:is not set|not defined|is required|is missing|must be set)/, (m) => [`the environment variable ${m[1] ?? m[2]} is not set`, 'Put a made-up value in "env" in demo.json if the demo can run on one. Never a real key.']],
  [/([\w./-]+): (?:command )?not found/, (m) => [`the program "${m[1]}" is not on this machine`, 'Install it, or film this on a machine that has it.']],
  [/ENOENT[^\n]*'([^']+)'|No such file or directory:? '?([^'\n]+)/, (m) => [`the file ${(m[1] ?? m[2]).replace(/^.*\/launch-set-[^/]+\/repo\//, '')} does not exist`, 'It may be generated or ignored by git. Create it in "setup", or list it under "include".']],
  [/EADDRINUSE|address already in use/i, () => ['its port is taken', 'Stop the other program or change the port.']],
  [/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|getaddrinfo|Could not resolve/i, () => ['it needs the network, which is cut off here', 'If that is expected and safe, set "network": true on that step.']],
  [/Missing script: "?([\w:-]+)/, (m) => [`package.json has no script called "${m[1]}"`, 'Use a script that exists.']],
];
export function diagnose(text) {
  const clean = text.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '');
  for (const [re, say] of CLUES) { const m = re.exec(clean); if (m) { const [missing, fix] = say(m); return { missing, fix }; } }
  return { missing: 'the cause is not one Launch recognises', fix: 'Read the output below.' };
}
class NotRunning extends Stop {
  constructor(what, output) { const d = diagnose(output); super(`${what}: ${d.missing}`, d.fix, 2); this.output = output; this.diagnosis = d; }
}

async function filmTerminal(p, sb, id, t, dir) {
  const cols = t.cols ?? 80, rows = t.rows ?? 20;
  const prompt = t.prompt ?? '\x1b[1;34m$\x1b[0m ';
  const rc = join(sb.root, 'rc');
  // OSC 133 is how shells tell a terminal where a command starts and how it ended.
  writeFileSync(rc, `PROMPT_COMMAND='printf "\\033]133;D;%s\\007\\033]133;A\\007" "$?"'\nPS1=$'${prompt.replace(/(\x1b\[[0-9;]*m)/g, '\\001$1\\002').replace(/\x1b/g, '\\e').replace(/'/g, "\\'")}'\nunset HISTFILE\nbind 'set enable-bracketed-paste off' 2>/dev/null\n`);
  const cut = p.isolated && !t.network;
  const plan = { cols, rows, cwd: join(sb.work, t.cwd ?? '.'), env: { ...sb.env, ...t.env }, prompt, argv: [...(cut ? NO_NET : []), 'bash', '--noprofile', '--rcfile', rc, '-i'], steps: t.steps ?? [], timeout: t.timeout ?? 180 };
  const planFile = join(sb.root, 'plan.json'), cast = join(sb.root, 'session.cast');
  writeJson(planFile, plan);
  const r = run('python3', ['-I', join(SKILL, 'scripts/pty_record.py'), planFile, cast], { timeout: (plan.timeout + 15) * 1000 });
  let result;
  try { result = JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { throw new Stop(`could not record a terminal: ${r.stderr.trim().split('\n').at(-1)}`, 'Launch needs python3 and bash.'); }
  if (result.error) throw new NotRunning(`take "${id}" stopped (${result.error})`, result.tail);
  const wrong = result.codes.findIndex((c, i) => c !== (result.expected[i] ?? 0));
  if (wrong >= 0) throw new NotRunning(`take "${id}": \`${(t.steps ?? []).filter((s) => s.run)[wrong]?.run}\` ended with exit code ${result.codes[wrong]}`, result.tail);
  mkdirSync(dir, { recursive: true });
  copyFileSync(cast, join(dir, 'session.cast'));
  return { duration: result.duration, exitCodes: result.codes, network: cut ? 'cut off' : t.network ? 'allowed' : 'not isolated' };
}

async function filmPage(p, sb, id, t, dir) {
  let server, child, url = t.url, log = '';
  try {
    if (t.serve) {
      child = spawn('bash', ['--noprofile', '--norc', '-c', t.serve.run], { cwd: sb.work, env: { ...sb.env, PORT: String(t.serve.port), ...t.env }, detached: true });
      child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
      let ended = null;
      child.on('close', (c) => { ended = c ?? 'a signal'; });
      const until = Date.now() + (t.serve.timeout ?? 60) * 1000;
      const base = `http://127.0.0.1:${t.serve.port}`;
      for (;;) {
        if (ended !== null) throw new NotRunning(`take "${id}": \`${t.serve.run}\` ended with ${ended} before the page was up`, log);
        if (await fetch(base, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false)) break;
        if (Date.now() > until) throw new NotRunning(`take "${id}": nothing answered on port ${t.serve.port}`, log);
        await new Promise((r) => setTimeout(r, 200));
      }
      url = base + (t.serve.path ?? '/');
    } else if (t.open) {
      if (!existsSync(join(sb.work, t.open))) throw new NotRunning(`take "${id}": ${t.open} was never made`, `ENOENT '${t.open}'`);
      server = await serve(sb.work);
      url = `${server.url}/${t.open}`;
    }
    const steps = (t.steps ?? []).map((s) => (s.upload ? { ...s, upload: [s.upload[0], join(sb.work, s.upload[1])] } : s));
    const r = await filmBrowser({ url, dir, viewport: t.viewport, scale: t.scale ?? 2, steps, regions: t.regions, ready: t.ready, offline: !t.network && !t.url });
    if (r.problems.length && !t.allowProblems) throw new NotRunning(`take "${id}": the page reported ${r.problems.length} problem(s)`, r.problems.join('\n'));
    return { duration: r.duration, drawnFrames: r.drawnFrames, problems: r.problems, network: !t.network && !t.url ? 'page: this machine only' : 'allowed', opened: t.open ?? t.url ?? t.serve.run };
  } finally {
    server?.close();
    if (child?.pid) try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
}

/** Films into `ws`. `only` limits it to some takes, but every take before them still runs: they may make its files. */
export async function shoot(ws, { approve, yes, retake = [], rev: known, say = () => {} } = {}) {
  const p = planShoot(ws);
  if (!yes && approve !== p.digest) throw new Stop(approve ? 'the plan changed since it was approved' : 'nothing has been approved to run yet', 'Run `launch plan`, read what it lists, then pass its digest: launch shoot --approve <digest>.');
  const all = Object.entries(p.demo.takes).filter(([, t]) => t.kind !== 'supplied');
  const have = ledger(ws);
  const want = all.map(([id]) => id).filter((id) => !have[id] || retake.includes(id) || retake.includes('all'));
  if (!want.length) return { filmed: [], plan: p };
  const last = Math.max(...want.map((id) => all.findIndex(([k]) => k === id)));
  const sb = sandbox(p);
  const filmed = [];
  try {
    for (const s of p.demo.setup ?? []) {
      const cmd = s.run ?? s, cut = p.isolated && !s.network;
      say(`setup    ${cmd}`);
      const r = run(cut ? NO_NET[0] : 'bash', [...(cut ? [...NO_NET.slice(1), 'bash'] : []), '--noprofile', '--norc', '-c', cmd], { cwd: sb.work, env: sb.env, timeout: (s.timeout ?? 300) * 1000 });
      if (r.status !== 0) throw new NotRunning(`setup: \`${cmd}\` ended with exit code ${r.status}`, r.stdout + r.stderr);
    }
    const rev = known ?? revision(p.repo, ws), content = contentHash(p.repo, ws);
    for (const [id, t] of all.slice(0, last + 1)) {
      const wanted = want.includes(id);
      say(wanted ? `filming  ${id}` : `running  ${id} (its take is kept; later takes need what it makes)`);
      const staging = join(sb.root, 'takes', id);
      const filmedAt = new Date().toISOString();
      const facts = await (t.kind === 'terminal' ? filmTerminal : filmPage)(p, sb, id, t, staging);
      if (!wanted) continue;
      writeJson(join(staging, 'take.json'), {
        kind: t.kind, source: 'captured', filmed: filmedAt, revision: { ...rev, content }, ...facts,
        commands: commandsOf({ takes: { [id]: t } }).map((c) => c.run), steps: t.steps ?? [], regions: undefined,
        approved: yes ? 'by --yes' : p.digest, tools: { launch: VERSION, hyperframes: hyperframesVersion(), node: process.version }, secrets: await secretsIn(t.kind, staging),
      });
      setAside(ws, id);
      cpSync(staging, join(takesDir(ws), id), { recursive: true });
      seal(ws, id);
      filmed.push(id);
    }
    rmSync(join(ws, 'BLOCKED.md'), { force: true });
    return { filmed, plan: p, print: null };
  } catch (e) {
    if (e instanceof NotRunning) { writeBlocked(ws, p, e, filmed); e.message += `\nWrote ${join(ws, 'BLOCKED.md')}`; }
    throw e;
  } finally { sb.close(); }
}

async function secretsIn(kind, dir) {
  const text = kind === 'terminal' ? transcript(await screens(join(dir, 'session.cast'))) : readJson(join(dir, 'page.json')).texts.flatMap((x) => x.text);
  return findSecrets(text.join('\n')).map((s) => s.kind);
}

function writeBlocked(ws, p, e, filmed) {
  const film = existsSync(join(ws, 'film.json')) ? readJson(join(ws, 'film.json')) : { scenes: [] };
  const have = new Set([...Object.keys(ledger(ws)), ...filmed]);
  const need = Object.entries(p.demo.takes).filter(([id]) => !have.has(id));
  const uses = (id) => (film.scenes ?? []).filter((s) => [s.shot, ...(s.shots ?? [])].some((x) => x?.take === id));
  const out = (e.output ?? '').replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').replaceAll(/\/\S*launch-set-[^/\s]+\/repo\/?/g, './').trim().split('\n').slice(-25).join('\n');
  write(join(ws, 'BLOCKED.md'), `# The demo does not run yet

**What stopped it.** ${e.message.split('\n')[0]}

**What to try.** ${e.fix}

\`\`\`text
${out}
\`\`\`

## Takes still missing

${need.map(([id, t]) => {
    const scenes = uses(id), seconds = scenes.reduce((n, s) => n + (s.duration ?? 0), 0);
    return `### ${id}\n\n- Show: ${t.shows ?? (t.steps ?? []).map((s) => s.run ?? s.click ?? s.hover).filter(Boolean).map((s) => `\`${s}\``).join(', then ') ?? 'see demo.json'}\n- Used in: ${scenes.map((s) => s.id).join(', ') || 'no scene yet'}${seconds ? ` (record at least ${Math.ceil(seconds)} s)` : ''}\n- Bring your own: \`launch import ${id} <recording.mp4 | session.cast | screenshot.png>\`\n`;
  }).join('\n')}
## What can go on without it

- The pitch, the script and every scene that only uses: ${[...have].join(', ') || 'text'}.
- \`launch cut\` and \`launch render\` still work. Missing takes show a slate that says "Pending capture", and the file is named \`animatic\`, never \`launch\`.

Nothing here was simulated to stand in for a run.
`);
}

/** Films again into a scratch workspace and says what no longer matches.
    `repo` films another copy of the project, `only` some takes, `fast` types without the acting. */
export async function refilm(ws, scratch, { repo, only, fast, ...opts } = {}) {
  mkdirSync(scratch, { recursive: true });
  const demo = readDemo(ws), here = resolve(ws, demo.repo ?? '..');
  let takes = Object.entries(demo.takes);
  if (only) {
    const last = Math.max(...only.map((id) => takes.findIndex(([k]) => k === id)));
    takes = takes.slice(0, last + 1).filter(([id, t]) => only.includes(id) || t.kind === 'terminal'); // earlier commands may make its files
  }
  // Waits are for the camera, except in programs that are being driven by keys.
  if (fast) takes = takes.map(([id, t]) => [id, t.kind !== 'terminal' ? t : { ...t, steps: (t.steps ?? []).map((s) => ({ ...s, pace: 0.001, ...(s.wait && t.steps.every((x) => !x.key && !x.type && !x.expect) ? { wait: 0.05 } : {}) })) }]);
  writeJson(join(scratch, 'demo.json'), { ...demo, takes: Object.fromEntries(takes), repo: repo ?? here, includeFrom: here });
  await shoot(scratch, { yes: true, ...opts });
  const pairs = [];
  for (const id of Object.keys(ledger(scratch))) pairs.push([id, await loadTake(ws, id), await loadTake(scratch, id)]);
  return pairs;
}

