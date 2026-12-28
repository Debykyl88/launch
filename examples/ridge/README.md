# ridge

Turns a CSV into a ridgeline chart and points at the row that does not fit.

![One of fourteen tram stops is busiest at 2 a.m. The chart finds it.](launch/out/launch-loop.webp)

```bash
node ridge.mjs trams.csv
```

It writes `trams.html`, one file with no dependencies. Open it, move over a ridge, read the value.

The first column names the row. Every other column is a number. The row whose shape agrees least with the others is drawn in amber and named in the terminal.

`trams.csv` is invented: 14 tram stops that do not exist, boardings per hour. `node make-data.mjs` writes it again.
