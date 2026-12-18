# Workflow conventions

## Configuration

Labels can be renamed, and trusted authors listed, per repo in `.github/macro-loop.json` at the repo root. Only the default branch's copy counts: a branch or a pull request can change the file in its own tree. `init` writes the file from its template, `skills/init/templates/macro-loop.json`, which also holds the defaults; the file counts once it is on the default branch.

Skills never read this file themselves: `scripts/trust.mjs` prints it as `config` (see **Trust and trust.mjs** in `core.md`), the file on the default branch over the defaults. A key the file sets overrides the default, and a key it leaves out keeps it. Without a file, the defaults.

`trusted` in the file is described in **Who is trusted** in `github.md`.

`uiKit` is the claude.ai URL of an artifact that renders the repo's UI markup, for `grilling` to build comparison pages on. `null` means the repo has none.

`mockup` is the image model `grilling` uses for mockups: `provider` `google` (key in `GEMINI_API_KEY`) or `openai` (`OPENAI_API_KEY`), or `null` for none, and that provider's `model`. The key comes from the environment only.

`goal` holds the limits of one `goal` run, each a positive integer: `maxHeld` (held children, 3), `maxMinutes` (since the run started, 180), `maxChildren` (children taken up, 10) and `maxParallel` (runs at once, 3). The defaults are chosen without data.

`security.waitBeforeMerge` (default `false`): with `true`, a PASS waits for the security comment `verify` posts on its head before `stage.mjs` gives `merge`; with `false`, the PR can merge first and a finding is fixed afterwards.

The rest of this plugin names labels by their default strings.

## Labels

| Kind | Label | Meaning |
|---|---|---|
| Priority | `P0` | Do now; other work waits |
| Priority | `P1` | Do next |
| Priority | `P2` | Do when there is room |
| State | `ready-for-agent` | Clear enough to implement |
| State | `needs-info` | Waiting on the requester for information |
| State | `needs-decision` | A person has to make a judgment call first |
| State | `wontfix` | Will not be done; the Issue is closed |
| Source | `source:requester` | Opened by the person who wants it |
| Source | `source:proxy` | Opened on someone else's behalf |
| Source | `source:discovery` | Opened from an observation (Discovery) |
| Source | `source:developer` | Opened by a developer working on the code |
| Skipped | `skipped:triage` | Work continued without triage |
| Skipped | `skipped:grilling` | The spec was written without a grilling session |
| Skipped | `skipped:spec` | Work continued without a spec |
| Skipped | `skipped:ui-placement` | A UI Issue was built without a chosen placement |
| Missed | `missed-by-verify` | A bug that a merged PR caused and its verify did not catch |

An Issue has been triaged when it carries a priority label. An open Issue without one is triage work.

The bug and feature Issue templates that `init` adds ask "How was this opened?". `triage` maps the answer to the source label:

| Answer | Label |
|---|---|
| I need this myself | `source:requester` |
| On someone else's behalf | `source:proxy` |
| While working on the code | `source:developer` |

`source:discovery` comes from the Discovery module, which is not part of this version.

## Missing inputs: warn, don't block

Each stage needs what the stages before it leave behind. When an input is missing:

1. **Warn.** Name what is missing and what it means for the later stages.
2. **Ask** whether to proceed anyway or run the missing stage first.
3. **On proceed,** add the stage's `skipped:*` label to the Issue, say so, and continue. **On stop,** name every missing input and the skill that produces each one.

Do not warn about a stage whose `skipped:*` label is already on the Issue.

| Missing input | Checked by | Label |
|---|---|---|
| A priority label on the Issue | `spec`, `implement` | `skipped:triage` |
| Decisions with reasons, from a grilling session in this conversation or written on the Issue | `spec` | `skipped:grilling` |
| A trusted spec comment on the Issue | `implement`, `verify` | `skipped:spec` |
| A `Placement:` line in a spec that has `UI: yes` | `implement` | `skipped:ui-placement` |

A skipped `verify` gets no label: no skill runs at merge time. Merged PRs without a verify marker show it instead.

## Short route

A change is small when it touches one behavior, needs at most three acceptance criteria and has no one-way door (nothing destructive or hard to reverse). A small change takes the short route: no grilling, a short spec, then `implement`, `open-pr` and `verify` as usual. Anything else takes the full route. The agent proposes the route and the person can overrule it in one word.

## No Issue yet

A skill that needs an Issue and cannot find one offers to create it, with a title and a short body describing the request, taken from the conversation. The offer names the `skipped:*` labels the new Issue will get, which are the stages before the entry skill that did not happen:

| Entry skill | Labels on the new Issue |
|---|---|
| `spec` | `skipped:triage` |
| `implement`, `open-pr`, `verify` | `skipped:triage`, `skipped:spec`, and `skipped:grilling` when the conversation holds no decisions with reasons |

An Issue created this way was never triaged, and a skill after `spec` finds no spec on it. `spec` checks grilling itself (see the table above). After the user agrees, create the Issue, add the labels, and continue with the new Issue.

## Working tree before implement

`triage`, `grilling`, `research` and `spec` treat the working tree as read-only: they never change files in the checkout, switch branches or move `HEAD`. They read files, `git log` and `git show origin/<default>:<path>`.

They also never run the repo's own code in the checkout: no scripts, generators, builds or tests, not even with `--help`, `--version` or `--dry-run`. A script can ignore its flags and write anyway. To learn what code does, read it.

To see code run, dispatch a subagent with the Agent tool's `isolation` set to `"worktree"`, and give it the commands to run and what to report. Its worktree usually starts at the default branch, but the user's settings can start it elsewhere. So its first command, in a Bash call of its own, is `git rev-parse HEAD origin/<default>`. Only if the two hashes differ does it run `git checkout --detach origin/<default>`, also on its own, to reach today's code: a worktree left detached keeps its branch after Claude Code removes it. Then it runs the commands there as written: no `cd`, no hand-made worktree, nothing that can fall through to the checkout if a step fails. If its result says the worktree was kept because files changed in it, remove the worktree and its branch afterwards (`git worktree remove --force <path>`, then `git branch -D <branch>`).

Never create a worktree by hand and `cd` into it to run code: if creating it fails, the commands after it run in the checkout.

The git commands never to run are in **Stay at the repo root** in `core.md`.
