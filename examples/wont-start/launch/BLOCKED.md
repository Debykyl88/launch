# The demo does not run yet

**What stopped it.** take "board": `npm start` ended with 1 before the page was up: the environment variable TIDE_FEED_URL is not set

**What to try.** Put a made-up value in "env" in demo.json if the demo can run on one. Never a real key.

```text
> harbour-board@0.3.0 start
> node server.mjs

harbour-board: TIDE_FEED_URL is not set. The board has no departures without it.
```

## Takes still missing

### board

- Show: a boat turning late and moving to the top of the board
- Used in: board (record at least 6 s)
- Bring your own: `launch import board <recording.mp4 | session.cast | screenshot.png>`

## What can go on without it

- The pitch, the script and every scene that only uses: text.
- `launch cut` and `launch render` still work. Missing takes show a slate that says "Pending capture", and the file is named `animatic`, never `launch`.

Nothing here was simulated to stand in for a run.
