# Contributing

```bash
npm run setup
npm test
```

One test file on its own: `node --test tests/unit.test.mjs` (a second or two). `tests/film.test.mjs` drives Chrome and FFmpeg.

- A film never shows something that was not filmed. A change that makes it easier to fake a take will not be merged.
- A new check needs a test with a film that fails it.
- After a change to how takes or cuts are drawn, render `examples/ridge` and look at the frames. Passing tests do not mean it looks right.
- Do not edit files in `takes/`. Film them again.
