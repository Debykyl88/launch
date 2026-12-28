# film.json: the script

```json
{
  "title": "ridge",
  "promise": "One command finds the row in your CSV that does not fit.",
  "fps": 30,
  "length": { "wide": [20, 30] },
  "look": { "ground": "#10263b", "ink": "#e6eef2", "accent": "#ffb52e", "display": "Barlow Semi Condensed", "weight": 600,
            "fonts": [{ "family": "Barlow Semi Condensed", "file": "../font/barlow-600.woff2", "weight": 600 }] },
  "scenes": [
    {
      "id": "chart", "duration": 7.4,
      "shot": { "take": "chart", "camera": [{ "on": "screen" }, { "at": 3.1, "over": 1.4, "on": "night", "fill": 0.94 }] },
      "text": { "text": "There it is.", "place": "bottom-left", "voice": true }
    }
  ],
  "loop": { "scenes": [{ "use": "chart", "duration": 5 }] }
}
```

Any object can hold a `"vertical": { … }` or `"loop": { … }` note. It is merged over that object for that format.

## Scene

`id`, `duration` (seconds), `shot` or `shots`, `text` (one or a list), `enter`, `ground`, `ink`, `css`, `custom`.

`enter`: `"cut"` (default), or `push`, `wipe`, `iris`, `fade`, as a word or `{ "type": "wipe", "from": "left", "over": 0.6 }`. `iris` takes `"at": [0.5, 0.5]`. The scene before it stays on screen underneath.

`custom`: a file in the workspace with free HTML, and optionally `<script>Launch.custom["scene-id"] = (t, root, { at, mix, ease }) => { … }</script>`. It must draw from `t` alone: no timers, no randomness, no fetching. Images go in `assets/`.

## Shot

| Key | Meaning |
| --- | --- |
| `take`, `from`, `to`, `speed` | Seconds, or a mark: `"done"`, `"done + 0.5"`, `"end"`. `from` equal to `to` is a still. The last frame holds |
| `delay` | Seconds to rest on the first frame |
| `at`, `until` | When the shot is on screen inside the scene |
| `place` | `full`, `left`, `right`, `top`, `bottom` (left and right become top and bottom in vertical) or `[x, y, width, height]` from 0 to 1 |
| `camera` | Moves, in order (below) |
| `keep` | What must stay in frame and uncovered. Default: the last thing the camera looks at. `[{ "on": "night", "from": 4 }]`, or `false` |
| `marks` | `{ "type": "circle", "on": "/error.*/", "at": 1.2, "over": 0.5 }`: `circle`, `box`, `underline`, or `spot`, which darkens everything else |
| `pointer`, `cursorSize` | `false` hides the pointer |
| `insert` | `{ "into": "film", "take": "loop", "from": 2, "loop": true }` plays a take inside a region of a page. Only where the page really has that picture |
| `style` | CSS for the plate |

## Camera

`{ "on": …, "at": 0, "over": 0.9, "fill": 0.86, "into": "full", "ease": "inOut" }`

- `on` in a terminal: `"output"` (all text), `"screen"`, or a pattern: `"/Night Market.*/"`. On a page: a region name or `"screen"`. Anywhere: `[x, y, width, height]` in the take's pixels.
- `fill`: how much of the frame the target takes. **"Make the result bigger" is this number.**
- `into`: the part of the plate to put it in: `top`, `bottom`, `left`, `right`, `middle`, or `[x, y, width, height]` from 0 to 1. Leaves room for words.
- `seenAt`: look for `on` at another moment of the take.
- `ease`: `inOut`, `out`, `in`, `snap`, `linear`. A slow `linear` move over a whole scene keeps a still alive.

The same script works in 9:16 because the camera is solved again for each frame shape. Add a `vertical` note where a tighter target reads better.

## Text

`text` (a newline breaks the line), `id`, `at`, `until`, `size` (`xl`, `l`, `m`, `s` or pixels), `place` (`top-left` to `bottom-right`, or `center`), `width`, `color`, `margin`, `motion` (`rise`, `wipe`, `fade`, `cut`), `style`.

Every line needs one of:

- `"proof": { "take": "run", "match": "it peaks at 02" }`: text that appears in the take. A string is literal, `/…/` is a pattern. Checked by `check`, and against a new run by `verify`.
- `"proof": { "take": "run", "missing": "Warning" }`: true because the take never shows it.
- `"proof": { "take": "chart", "seen": "one ridge rises where the others are flat" }`: something only a person can see. Reported as such.
- `"voice": true`: narration that claims nothing. `"voice": "label"` is for a name or a date, and `check` will not ask about its numbers.

Match the part of the output that makes the sentence true, not a word that happens to be there.

## Look

`ground`, `ink`, `accent`, `display`, `weight`, `tracking`, `leading`, `margin`, `motion`, `mark`, `markWidth`, `spot`, `fonts`, `css`, and `terminal`: `{ "bg", "fg", "cursor", "weight", "ansi": [16 colours] }`.

Archivo (variable, 62 to 125% wide) and Commit Mono are bundled. Bring other faces as `.woff2` files you may redistribute.

## The HyperFrames project

`cut/<format>/` is a normal HyperFrames project: `npx hyperframes preview` opens it in Studio. If you edit a file in `compositions/`, Launch keeps your version from then on and `check` reminds you. `launch cut --force` throws hand edits away.
