# The band

A band above the Claude Code prompt while `triage`, `grilling`, `research`, `spec`, `implement`, `open-pr`, `verify` and `goal` work on Issues: one row per Issue this session touched, saying how far along it is, whose turn it is, and what you do next, so you can look away during a long run. Each row links its Issue and the GitHub documents the session saw: spec, PR and verdict (see [Links](#links)).

It only observes: no GitHub calls (one local `git remote get-url origin` per session, for the links), it changes nothing in macro-loop's skills.

## Requirements

- Claude Code 2.1.287 or later (mods).
- The band is drawn in the terminal and the desktop app only. In VS Code, mobile, `-p` and the SDK nothing is drawn.

## Install

It ships with the `macro-loop` plugin: install that (see its [README](README.md)) and restart Claude Code. The band shows in terminal and desktop sessions started after that.

To try a local checkout, run `claude --plugin-dir <path to plugins/macro-loop>` for one session, or add the folder to `CLAUDE_CODE_PLUGIN_DIRS` as in the Claude Code docs; the plugin reloads when a file in it is saved.

## The band

```text
▶  #12   ●●●●◐○  verify                        r2  14m     [Spec]  [PR#109]
◆  #7    ●●●●●◐  merge     needs your merge    r3  34m     [Spec]  [PR#110]  [Verdict]
◆  #108  ●◐○○○○  grilling  needs your answers      24m
◆  #93   ◐○○○○○  triage    reply to read           24m
```

A goal (`/macro-loop:goal`) shows as one row on top for its tracking Issue (goal #26 below), with its children as a tree under it (`goal` with ordinary Issues draws those Issues' rows and no goal row):

```text
▶  #26    ■■□□    goal 2/4                    15m
▶  ├ #27  ●●●●◐○  verify                      12m
◆  └ #28  ●●●●●◐  merge     needs your merge  15m
```

The goal's track is a bar of one cell per child: `■` for each child done, `□` for the rest. It says `needs your merges` once every child passed, and drops when the tracking Issue is done.

A child the goal holds for a decision reads `held` and `needs your answers` on the grilling cell: you answer it in the goal's question round, not in an interview. It is held when its stage check says a decision is needed, or when the session adds the `needs-decision` label to it (the name macro-loop's config gives); its next other stage check, or removing the label, clears it. Without a goal, the same Issue reads `grilling  needs your answers`.

When `goal` runs ready Issues in its workflow, each Issue it carries gets a row: `▶`, the stage `running` and the track at the stage the run starts it from, from the `execute.mjs` output on. The row stays `▶` while the workflow runs in the background, whether or not Claude is working, until the band sees that Issue's result: its `trust.mjs --pr` check, its stage check, or `execute.mjs --report`. After the `trust.mjs --pr` check the row reads `verify` and `report to read`, until its next stage check. The band does not see which stage inside the workflow an Issue has reached. The Issues the run leaves out get no row.

While a verifier that `verify` started in the background runs, the row of its Issue reads `▶ verify`, also after Claude's turn ended. The security review after a PASS never changes the verdict, so the row stays yours and reads `needs your merge · review running`. With `security.waitBeforeMerge` on, the merge waits for that review: the row reads `▶ merge` and `review running`, or `◆ merge` and `needs a security review` when none runs.

Each row is one Issue, in fixed columns: symbol, Issue number, progress track and stage, what you do, verify round, elapsed time, then one column per document: spec, PR, verdict. A column keeps its place on every row, so a time or an action that changes length moves nothing after it. The Issue being worked on comes first, then the others in the order they stopped, oldest first. Past four Issues the band shows four rows and `+N more`. A done Issue leaves at the next turn. A merge the session makes with `gh api` marks the PR's row done; one made elsewhere shows at the next stage check. A row whose stage check failed stays, with what was seen before, until a check succeeds; for an Issue the session never read, it leaves with the next Issue.

| Symbol | Meaning |
|---|---|
| ▶ | Claude is working |
| ◆ | your turn |
| ◇ | someone else's turn |
| ? | the stage could not be read |
| ✓ | done |

The symbol, the track and the action are drawn in the row's color; the stage, round and time are dim. Color only repeats the symbol.

**Track.** Six cells: triage, grilling (with research and spec), implement, open-pr, verify, merge. `●` passed, `◐` where the Issue is, `○` still ahead. `resumable` and a `wait` for the requester sit on triage, a `wait` for the security review on merge; a NEEDS-FIX verdict sends the Issue back to implement; `stop` and a failed stage check keep the last position seen.

| State | Stage | What you do |
|---|---|---|
| Claude working | the skill's stage | (nothing) |
| A run carrying it (▶) | `running` | (nothing) |
| A verifier running (▶) | `verify` | (nothing) |
| The run reported | last stage seen | `report to read` |
| Interview waiting on you | `grilling` | `needs your answers` |
| Child held under a goal: a decision is needed | `held` | `needs your answers` |
| PASS, merge is yours | `merge` | `needs your merge` |
| The same, the security review still running | `merge` | `needs your merge · review running` |
| `wait` for the security review, running (▶) | `merge` | `review running` |
| `wait` for the security review, none running | `merge` | `needs a security review` |
| `stop` | last stage seen | `needs your decision: NEEDS-FIX 3×` (or another short reason; `needs your decision: read the Issue` when none is known) |
| A skill asked a question, the turn ended | the skill's stage | `needs your answer above` |
| `resumable` | `triage` | `reply to read` |
| `wait` for the requester (◇) | `triage` | `waits for the requester` |
| `stage.mjs` failed (?) | last stage seen | `stage check failed` |
| `done` (✓) | `merge` | (nothing) |

- Elapsed time is whole minutes, then hours (`14m`, `1h5m`, `2h`), redrawn every minute: how long Claude has worked, or how long the row has waited on someone.
- The round (`r2`) and the PR appear only when the session saw them.

## Links

Each row's Issue number opens the Issue. At the band's right edge come the Issue's documents, each in its own column whatever the stage, so they line up from row to row:

| Column | Opens |
|---|---|
| `[Spec]` | the Issue's spec comment |
| `[PR#<p>]` | the pull request |
| `[Verdict]` | the PR's last verify verdict |

- A document shows only once the session saw its id: the spec, the PR's last verdict and its result come from macro-loop's `trust.mjs` output, the PR also from `open-pr` creating it, on the row of the Issue its head branch names (`<n>-<slug>`). A PR whose branch names no Issue with a row changes no row. A cell not seen stays empty; the others stay.
- Owner and repo come from `git remote get-url origin`, read once per session (`https://github.com/o/r.git`, `git@github.com:o/r.git` and `ssh://git@github.com/o/r`). With no GitHub remote the band shows no documents and the Issue number is plain text.
- The labels read as plain text where a terminal cannot click. The terminal draws each as an OSC 8 hyperlink, the desktop app as an anchor.

## Narrow terminals

Whole columns drop, never parts of one row, so the rows stay lined up: the round first, then the time, then the action, then `[Verdict]`, `[Spec]` and `[PR#<p>]`, then the track. The symbol, the Issue number and the stage always stay.

## Limits

- State lives in memory: it is cleared on `/clear`, `--resume` and a plugin reload. A resumed `goal` refills it at its next stage check.
- Of the agents running in the background, the band follows only the verifiers and security reviewers the session itself starts; a workflow's, and every other agent, change no row. A security reviewer that ends its turn to wait for agents of its own counts as ended until it goes on.
- A row reads `merge` only after a stage check says so. When `verify` runs on its own, outside `goal`, its row stays on `verify` after a PASS.
- A command counts only where the shell runs it: one that is only text, such as in an `echo` or a heredoc, changes no row. A call inside another shell, such as `bash -c "..."`, is not read either; the next plain stage check shows the state.
- One session's band knows only that session's Issues.
- While a permission dialog is up, the terminal does not draw the band; the dialog is the signal.
- Opening a link depends on the terminal. In the Windows fullscreen CLI, Alt+click opens it once (Ctrl+click opens it twice: the fullscreen UI and the terminal both handle it). In herdr on macOS, Ctrl+click opens it; Shift+Cmd+click leaves it to the terminal's own link handling. Elsewhere, click the way your terminal opens OSC 8 links (often Ctrl+click or Cmd+click).
- Where Claude Code does not detect OSC 8 support (the Windows fullscreen CLI and Ghostty with herdr among them), it draws a link as its label and the full URL; the band clips each cell to one line, so only the label shows and it cannot be clicked. Set `"FORCE_HYPERLINK": "1"` in the `env` block of `~/.claude/settings.json` to make the labels clickable.

## Turn it off

The band is part of `macro-loop`. To drop it, disable the plugin; there is no separate switch.
