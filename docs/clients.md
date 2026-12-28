# What was tested in each client

Tried on Linux in December 2026, with Node 22.24. One run each, so read it as "this works", not as "this always works".

| Client | What we did | Result |
| --- | --- | --- |
| Claude Code 2.1.358, plugin | `claude plugin validate`, added this repository as a marketplace from GitHub, installed `launch@launch` | Installed. The skill is listed as `launch:launch` |
| Claude Code 2.1.358, first film | Ran `/launch:launch . --audience developers --duration 22` without anyone answering, on a small repository the agent had not seen | Finished in 27 turns, about 6 and a half minutes: wide, vertical and loop, all checks passing. The result is [`examples/dupes`](../examples/dupes) |
| Claude Code 2.1.358, second request | New session, plain words: "Shorten the intro of our launch video and make the result bigger" | Found the skill on its own, changed `film.json` only, rendered again. Every take kept its hash |
| Claude Code 2.1.358, a line that became false | Project skill, on the history from `examples/blame`: "a user says that is wrong now. What happened? Do not change anything" | Ran `launch blame`, named the right commit, changed nothing. In an earlier try it searched the history by hand, also correctly, so the skill now says to use the command |
| Claude Code 2.1.358, before and after | Same history: "Which commit broke what our launch video shows? Make me a before and after I can put in the pull request" | Ran `launch blame --film`, checked the film and handed over the three files |
| Claude Code 2.1.358, project skill | Copied to `.claude/skills/launch`, then `/launch` with a question about its contents | Loaded |
| Codex CLI 0.180.0, plugin | `codex plugin marketplace add`, `codex plugin add launch@launch`, then `codex debug prompt-input` | Installed, and the skill is in the prompt Codex builds |
| Codex CLI 0.180.0, repository skill | Copied to `.agents/skills/launch`, then `codex debug prompt-input` | Found |
| `npx skills add`, for Claude Code and Codex | Installed from GitHub into an empty project | Installed for both. Codex lists it |
| Claude Code, the two questions (kind and music) | Added after the runs above. The commands and films behind them were tested, the conversation was not | Not tested in a new session |
| Codex, making a film | Not tested: we had no signed-in Codex | Unknown |
| Cursor, Copilot, Gemini CLI and others | Not tested | The skill needs only a file to read and a shell |

## Asking for it

| Client | How |
| --- | --- |
| Claude Code, plugin | `/launch:launch ./my-project --audience developers --duration 25`, or plain words |
| Claude Code, personal or project skill | `/launch ./my-project --audience developers --duration 25`, or plain words |
| Codex | "Use the launch skill to make a 25-second film of this repo" |
| Anything else | "Read skills/launch/SKILL.md and follow it for ./my-project" |

The options are read by the agent, not by a parser, so "for designers, about 20 seconds" works as well.
