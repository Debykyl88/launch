# Launch's own film

Two passes, and no more.

1. Launch films [`examples/ridge`](../examples/ridge) and cuts it. The results are in `examples/ridge/launch/`.
2. Launch films itself doing that, from a real terminal and ridge's real README, and cuts this film. The first pass is brought in as footage with `launch import`.

Nothing in the second pass starts a second pass: `demo.json` only films commands inside `examples/ridge`, and it does so in a temporary copy. The `promo/` folder in that copy is never filmed or rendered.

## Make it again

From the root of the repository, after `npm run setup`:

```bash
alias launch="node $PWD/skills/launch/scripts/launch.mjs"
cd promo
launch check --format all
launch render --format all
```

That uses the sealed takes in `promo/takes/`. To film them again, which takes a few minutes:

```bash
launch plan
launch shoot --yes --retake all
```

## What is staged

- Waiting time is shortened. The takes keep the real times, and the shots say so with `idle` in `film.json`.
- The README in the opening is ridge's own file shown as a plain page by `readme-page.mjs`. It is not a picture of GitHub.
- "ridge" and its tram data are made up for this repository.
- The change that makes the film false (one row removed from the CSV) is made on camera, on purpose.

## Other pictures

`social.html` is the 1280 x 640 card for links to this repository. Screenshot it at that size after editing; the current one is `out/social-preview.png`. Its terminal lines are quoted from a real `launch verify`, with the ones in between left out.
