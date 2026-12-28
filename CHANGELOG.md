# Changelog

## Unreleased

Ask, then hand over something ready to post.

- The skill asks what kind of video you want (`launch`, `teaser`, `demo` or `feature`) and what music. `launch new` takes `--kind` and `--music`.
- Music in the wide and vertical films: three moods composed by Launch, which follow the cuts, the typing, the camera and the marks, and a `feel` for each scene; or your own file with its licence. Films without `music` stay silent.
- `render` saves a cover for each film, and the skill writes the text of the post.
- `look.safe` keeps vertical text away from the strips that apps cover with their buttons.
- `setup` says so when npm is not installed.
- `blame` names files correctly when git is set to `diff.mnemonicPrefix`.

## 0.2.0

Which commit made this line false?

- `launch blame` finds the commit that made a line of the film false, by running the demo on older versions.
- `launch blame --film` films that commit: the same demo before and after, side by side, with the text for the pull request.
- A proof can be that something is `missing` from a take.
- Words no longer stay visible from one scene into the next.
- `docs/research.md` now says plainly that other tools record demos again in CI.

## 0.1.0

First version.

- Reads a repository, compares two openings and films the real thing in a terminal or a browser, after you approve the exact commands.
- Cuts wide, vertical and loop films with HyperFrames 0.10.79 from one `film.json`.
- `check` finds claims without proof, covered action, text a phone cannot read, changed takes and possible secrets.
- `verify` runs the demo again and exits with 1 when a sentence stopped being true.
- Works as a skill or a plugin in Claude Code and Codex.
