# demo.json: what to film

```json
{
  "repo": "..",
  "setup": [{ "run": "npm ci --ignore-scripts", "network": true }],
  "env": { "NO_COLOR": "1" },
  "include": ["dist"],
  "volatile": ["/build [0-9a-f]+/"],
  "takes": {
    "run":  { "kind": "terminal", "cols": 48, "rows": 9, "shows": "…", "steps": [{ "run": "node ridge.mjs trams.csv" }] },
    "chart": { "kind": "page", "open": "trams.html", "shows": "…", "regions": { "night": "[data-row='Night Market']" }, "steps": [{ "wait": 3 }, { "hover": "night" }] }
  }
}
```

Takes run in order in one throwaway copy of the repository, so a page can open a file that a command before it made. The copy holds what git tracks or would track; `.env` files never go in. `include` adds ignored files such as a build.

| Key | Meaning |
| --- | --- |
| `setup` | Commands that run off camera. A string, or `{ "run", "network", "timeout" }`. Put helper programs in `$LAUNCH_BIN`; it is on PATH |
| `env` | Made-up values the program needs. Never a real key |
| `volatile` | Patterns `launch verify` should not compare. Durations, dates and temporary folders are already ignored |
| `shows` | What a person should see. `BLOCKED.md` repeats it when the take fails |

## Terminal takes

A real bash on a real pseudo-terminal. Keys go in one at a time and everything that comes back is stored with its time as `session.cast` (asciicast, which asciinema plays). The film draws the text itself, so it stays sharp at any size and takes on the film's colours.

`cols`, `rows`, `cwd`, `prompt`, `env`, `network`, `timeout`, and `steps`:

- `{ "run": "cmd", "exit": 0, "timeout": 60 }` types it, presses Enter, waits for the prompt. Another exit code stops the take.
- `{ "type": "text" }`, `{ "key": "enter" }` (tab, esc, up, down, left, right, space, backspace, ctrl-c, ctrl-d), `{ "expect": "regex" }` for programs that take over the screen.
- `{ "wait": 0.8 }`, `{ "mark": "done" }`. Marks name a moment for `film.json`.

**Choose `cols` for the phone.** 40 to 60 columns can be read there. More than 90 is texture.

Long waits: set `"takes": { "run": { "idle": 0.5 } }` in `film.json`. It shortens silences only, and `check` says so.

## Page takes

Real Chrome, real pointer and key events, the frames Chrome drew. Give one of:

- `"open": "file.html"`: a file in the copy.
- `"serve": { "run": "npm start", "port": 3000, "path": "/", "timeout": 60 }`: a local server. `PORT` is set for it. Its network is not cut off.
- `"url"` with `"network": true`: a page elsewhere. Only with permission to show it.

`viewport` (default 1280 x 720), `scale` (default 2 device pixels), `ready` (a selector to wait for), `regions` (names for selectors: the camera uses them), `allowProblems` (page errors normally stop the take), and `steps`:

- `{ "hover": "night", "over": 1.1 }`, `{ "click": "save" }`, `{ "move": [640, 360] }`: a region name, a selector or a point.
- `{ "type": "text" }`, `{ "press": "Enter" }`, `{ "scroll": 600, "over": 1.2 }`, `{ "upload": ["#file", "trams.csv"] }`, `{ "waitFor": ".done" }`, `{ "wait": 1 }`, `{ "mark": "drawn" }`.

Animations that run on load are started again when filming starts, so the beginning is in the take. Region boxes are noted after every step.

## Supplied takes

`launch import board demo.mp4 --by "Ana" --licence "her own recording"`. Takes mp4, mov, webm, gif, png, jpg, webp and `.cast`. They are marked as supplied in the report. Launch cannot read text inside them, so look for names, keys and other tabs yourself. Prove a line about one with `"proof": { "take": "board", "seen": "what a person sees in it" }`. List them in `demo.json` as `{ "kind": "supplied", "shows": "…" }`.

## Safety

`launch plan` prints every command, the files they run and the lines in them worth a look. `shoot` refuses to start without the digest of exactly that plan. Your environment and home folder are not passed on, and on Linux with user namespaces the network is cut off for commands unless you allow it.

This limits accidents. It is not a security boundary: a command can still read files your user can read. Film code you do not trust in a container or a VM.

## Sealed

Each take gets a `take.json` (revision, commands, exit codes, time, tools) and an entry in `takes/ledger.json` with the hash of every file. `cut` stops if one has changed. `--retake` moves the old take to `takes/_outtakes`.
