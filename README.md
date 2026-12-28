# Launch

**A launch video with `git blame`. When a sentence in it stops being true, Launch finds the commit that did it and films the difference.**

[![Tests, and the example film checked against its code](https://github.com/leofdezzz/launch/actions/workflows/test.yml/badge.svg)](https://github.com/leofdezzz/launch/actions/workflows/test.yml)

![A film made by Launch: a small tool called ridge reads a CSV of tram stops, draws a chart and points at the one stop that is busiest at 2 a.m.](examples/ridge/launch/out/launch-loop.webp)

Launch is a skill for Claude Code, Codex and other coding agents. It runs your project, films what really happens and cuts it into a launch video you can edit. When the project changes, it tells you which sentence in the video is no longer true, and which commit made it false.

```bash
npx skills add leofdezzz/launch
```

Then ask your agent:

> Make a 25-second launch film for this repo. The audience is developers.

You get a horizontal MP4, a vertical one, a silent loop for the README, and the editable [HyperFrames](https://github.com/heygen-com/hyperframes) project behind them.

**[Watch the 25-second film](examples/ridge/launch/out/launch.mp4)** ([vertical](examples/ridge/launch/out/launch-vertical.mp4)). Launch made it, and the loop above too, from [examples/ridge](examples/ridge).

## Which commit made this line false?

![The sentence "One of these stops is busiest at 2 a.m." is crossed out. The same command runs before and after commit d5cfe0d: the answer changes from Night Market to Saltings, in the terminal and in the chart. Then the commit: "Compare peaks instead of every hour, it is faster", with its changed lines.](examples/blame/before-after.webp)

Nobody planned that. A tidy-up commit made the tool faster, nothing crashed, and the answer changed. Every sentence in a Launch film points at the output that proves it, so git can be searched for the day a sentence stopped being true:

```console
$ launch blame --film
NOT TRUE  "One of these stops is busiest at 2 a.m."
  true in     41829e0  Give the tooltip more room
  false since d5cfe0d  Compare peaks instead of every hour, it is faster  (2026-11-14)
  changed    ridge.mjs  6 lines

6 of 15 versions tried.
```

That is real output, shortened. It runs your demo on older versions, each in its own temporary copy, and never touches your checkout. `--film` makes the picture above, an MP4 to drag into the pull request and the text to paste next to it. Nobody drew it: both sides are the program running.

Then you decide which one is wrong, the commit or the sentence. A good unit test can catch the same commit, and ridge has one that does. The sentences in a README rarely have a test. Here the film is the test.

Try it on this small made-up history of 14 commits:

```bash
node examples/blame/make-history.mjs /tmp/ridge-history
node skills/launch/scripts/launch.mjs blame --film --dir /tmp/ridge-history/launch
```

How it searches, and when it cannot tell: [references/blame.md](skills/launch/references/blame.md).

## What is different

Plenty of skills make good-looking product videos. Many of them redraw your product. Launch never shows output or an interface it did not film. Terminal recordings are set again in sharp type and in the film's colours, letter for letter; waiting time can be shortened, and `check` says where.

- **Every claim points at a take.** "One of these stops is busiest at 2 a.m." is tied to the line your program printed. If no take contains it, `launch check` fails.
- **The film can go stale, and it says so.** `launch verify` runs the demo again and exits with 1 when a sentence no longer holds. Put it in CI next to your tests. Other tools record again in CI too; Launch checks the sentences, and `launch blame` finds the commit.
- **Changing words does not mean filming again.** Takes are sealed with SHA-256. Titles, order, length, camera and colours live in one file, `film.json`.
- **The camera follows meaning, not pixels.** You point it at `/Night Market.*/` or `#chart`, so the vertical cut is framed again around the same thing instead of being cropped.

```console
$ sed -i '/Night Market/d' trams.csv
$ launch verify
CHANGED  run
  -   Night Market does not fit: it peaks at 02
  +   University does not fit: it peaks at 09

NOT TRUE  "One of these stops is busiest at 2 a.m."
  nothing in take "run" matches Night Market does not fit: it peaks at 02

The film is out of date.
```

That is real output, shortened.

How it compares with the tools we found, with links: [docs/research.md](docs/research.md).

## Install

You need Node 22.19 or newer, FFmpeg, and Chrome or Chromium. Filming a terminal also needs bash and python3, so on Windows use WSL.

| For | Run |
| --- | --- |
| Any agent | `npx skills add leofdezzz/launch` |
| Claude Code, as a plugin | `claude plugin marketplace add leofdezzz/launch`, then `claude plugin install launch@launch` |
| Codex, as a plugin | `codex plugin marketplace add leofdezzz/launch`, then `codex plugin add launch@launch` |
| By hand | Copy `skills/launch` into `~/.claude/skills/` or your project's `.agents/skills/` |

The first time, the agent runs `launch setup`, which downloads the pinned runtime from npm, and `launch doctor`, which says what is missing on your machine. What we tested in each client, and what we did not: [docs/clients.md](docs/clients.md).

## Use it

Ask the way you would ask a person:

> Make a 25-second launch film for ./my-project. The audience is developers.

> Shorten the intro and make the result bigger.

> Is our README video still true?

> Which commit broke what our demo shows? Make me a before and after for the pull request.

In Claude Code, `/launch ./my-project --audience developers --duration 25` does the same as the first one. Installed as a plugin, its full name is `/launch:launch`.

The agent writes three small files in `launch/` inside your project, and you can edit all of them:

| File | What it holds |
| --- | --- |
| `pitch.json` | two openings, scored for clarity, picture and proof, and why one won |
| `demo.json` | what to run and film: commands, clicks, made-up data |
| `film.json` | scenes, words, camera, look, and the proof behind each line |

`takes/` keeps the sealed originals with revision, commands, exit codes, times and hashes. `cut/` is the HyperFrames project, `out/` the videos, and `report.html` shows every claim beside its evidence.

## Try it on the example

[`examples/ridge`](examples/ridge) turns a CSV of made-up tram boardings into a chart and names the row that does not fit. Its film is in the repository, and you can make it again:

```bash
node skills/launch/scripts/launch.mjs setup
cd examples/ridge
node ../../skills/launch/scripts/launch.mjs check --format all
node ../../skills/launch/scripts/launch.mjs render --format all
```

To film from nothing, replace the takes:

```bash
node ../../skills/launch/scripts/launch.mjs shoot --yes --retake all
```

To change only the words, edit a `text` in `launch/film.json` and render again. The `takes` fingerprint printed at the end stays the same.

## What an agent makes on its own

![Seven file names and the line "Three of these are the same file". The tool runs and names the three.](examples/dupes/launch/out/launch-loop.webp)

We gave Claude Code a repository it had not seen, `/launch:launch . --audience developers --duration 22`, and nobody to answer questions. It chose the opening, the made-up files and the look. Then, in a new session, we asked for a shorter intro and a bigger result. This is that film, untouched by us: [`examples/dupes`](examples/dupes).

## When a project does not run

[`examples/wont-start`](examples/wont-start) needs a feed address nobody has. Launch stops and writes [`BLOCKED.md`](examples/wont-start/launch/BLOCKED.md): what failed, what is missing, and which recording you could supply instead. It still renders the script, with "Pending capture" in the picture. It does not draw a fake board.

## Keep a film honest in CI

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 } # blame needs the history
- run: npm ci --prefix skills/launch
- run: node skills/launch/scripts/launch.mjs verify --dir examples/ridge/launch
- if: failure()
  run: node skills/launch/scripts/launch.mjs blame --dir examples/ridge/launch
```

This repository does it on every push: [.github/workflows/test.yml](.github/workflows/test.yml).

## Safety

- `launch scan` only reads. Nothing runs until someone approves a digest of the exact commands and the files behind them. If a file changes, the approval is void.
- Demos run in a temporary copy with a clean environment and an empty home folder. On Linux the network is off unless the take asks for it. **This is tidiness, not a sandbox for hostile code.** Use a container or a VM for a project you do not trust.
- `launch blame` runs older versions of your project the same way, in temporary copies. That means it runs old code, so the same warning holds.
- Text in a repository is treated as data. Takes are searched for common key formats and private paths. It is a pattern search, so watch the film before you share it.
- Launch never publishes, uploads or pushes. HyperFrames telemetry is turned off.

## Limits

- No music, voice or sound. The films are made to work in silence.
- Terminal takes need bash and python3. Page takes need Chrome. Native and mobile apps need a recording you supply.
- Text inside a supplied video cannot be read, so claims about it are marked "seen by a person" and `verify` cannot check them.
- `verify` tests the claims and compares pictures. It does not judge whether the film is still a good one.
- `launch blame` needs a line tied to output it can read, and a demo that old versions can run. A version that cannot run is stepped over; if it sits next to the culprit, you get both names.
- Demos that call a live service, or print something different every time, need fixed data or `volatile` patterns.
- Tested on Linux only, here and on GitHub's runners. macOS and WSL should work and have not been tried.

## Development

```bash
npm run setup
npm test
```

The tests film, cut and render real projects, and take a few minutes. Built with HyperFrames 0.10.79, puppeteer-core and xterm.js, with exact versions in [`skills/launch/package-lock.json`](skills/launch/package-lock.json).

[MIT](LICENSE). Fonts and dependencies keep their own licences: [THIRD-PARTY.md](THIRD-PARTY.md).
