# Blame: which commit made a line false

```
launch blame                       every line that is false today
launch blame "2 a.m."              one line. If it holds today: when did it become true?
launch blame --since v1.2.0        it was true in v1.2.0, look after that
launch blame --film [--draft]      also film the commit, before and after
launch blame --json                the same facts for a script
```

Without `--film` nothing is written in the project.

## How it searches

1. It runs the demo on the project as it is now and keeps the lines whose `proof.match` is not in the output.
2. It takes the version the film was sealed on as the last good one. If the line does not hold there, it looks further back, in doubling steps.
3. It tries the version halfway, then half of what is left, until two neighbours differ. 1,000 commits take about ten runs. On the main line a merge counts as one step.

Today's `demo.json` runs on every version, so all of them answer the same question. Only the takes a line needs are run, and earlier terminal takes in case they make its files. `setup` runs for each version, so a slow install is a slow blame.

Each version is written out to its own temporary folder. The checkout, the index and the stash are not touched. Files listed under `include`, such as `node_modules`, come from today's project, so an old version may meet newer dependencies.

## When it cannot tell

| It says | It means |
| --- | --- |
| `or <hash> (the demo does not run there)` | That version sits next to the culprit and could not be tried. The change is in one of them |
| `your uncommitted changes` | The last commit still holds |
| `no commit was found where it held` | The film was sealed on work that was never committed, or the clone is shallow. In CI use `fetch-depth: 0` |
| `it already held in <hash>` | It has been true since the first commit |
| `the last commit agrees with every one before it` | The output is not the same twice. Use fixed data |

It searches for one change. If a line went false, true and false again, it finds one of the times it went false, the one its steps land on. Use `--since` to choose. Lines proved with `seen` or `missing`, and supplied recordings, are left out.

## The film

`launch/blame/<commit>.mp4`, `.webp` and `.md`, and the workspace behind them in `launch/blame/<commit>/`. In a pull request, paste the text of the `.md` and drag the `.mp4` in: its image link only works next to the file. The workspace is an ordinary Launch workspace: edit its `film.json`, then `launch check` and `launch render --dir` it. It opens on the sentence, runs both versions in the same frame, moves in on the line where they part, shows the page they made if it differs, and ends on the commit.

The film shows the commit's hash, date, subject and a few changed lines. No author. Lines that look like a key are left out, by pattern, so look before you post it: a commit subject can hold a name or an internal ticket.

The commit is where the sentence stopped being true. That does not make it a mistake. Sometimes the sentence should change.
