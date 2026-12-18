# goal keeps its records locally or on GitHub

Status: Accepted

`/macro-loop:goal` is the one command for a goal, whatever its size. Where its records go is a choice, not another command: `init`, or the first `goal` run, asks, and `scripts/records.mjs` alone reads and saves the answer. A person's own choice in `.macro-loop/config.json` wins over the repo's `.github/macro-loop.json`. With no choice, it asks.

With local records the spec, tasks and results are one file under `.macro-loop/`, never committed. One goal opens one draft PR. Labels, trusted comments, `skipped:*` records and verdicts do not apply, and the result is called self-checked, never PASS. The only things sent to GitHub are the push and the draft PR the person approved. The GitHub run is unchanged.

A local run keeps going through Claude Code's own `/goal`, set by the mod's `set_goal` tool after the person's yes, not through a loop of our own (ADR-0018). The tool always adds a turn limit and a stop for questions.

Why: two commands made the person choose by storage, not by what they wanted to do. One PR per child Issue gave many small PRs to review: 55 of 97 merged PRs came from 6 tracking Issues. A project may have no GitHub repo, or belong to someone else.

Supersedes ADR-0022, whose record and self-checked rules stay.
