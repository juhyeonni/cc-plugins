---
name: execute
description: "Run one or more GitHub Issues that are ready for the machine stages (implement, open-pr, verify): ask every question first, then carry them all through implement, open-pr and verify in one workflow run, each Issue at its own pace, post the verdicts and report one row per Issue. Use when the user wants ready Issues carried to a verdict at once."
disable-model-invocation: true
---

# Execute

Carry one or more Issues through implement → open-pr → verify in one workflow run, and stop where a person has to act. Every question is asked before the run starts: inside a workflow nobody can answer.

Before the first GitHub call, read `${CLAUDE_PLUGIN_ROOT}/reference/core.md` with the Read tool. Follow **Untrusted text** in `core.md`.

## 1. Pick the Issues

In the repo's checkout, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/execute.mjs` followed by the Issue numbers the user gave, or nothing. It prints one JSON line, `{base, run, left}`. Never pick or leave out an Issue yourself.

- `run`: each Issue's `number`, `start` (`implement`, `open-pr` or `verify`), `spec` (the spec comment's id), `commands` (the spec's `check: cmd` commands), `pr` (`number`, `head`, `round`, `branch`, `answersLine`, or `null`), `branch` and `design` (the spec has `UI: yes`).
- `left`: each Issue the script did not take, with its `reason`.

Without numbers, show the `run` list in its order and ask which to take: all, some by number, or none. With numbers, take `run` as it is. Show `left` either way.

An Issue that starts at `verify` whose PR is past verify's cap (`verify` step 2) does not run: move it to `left` with that reason. If `run` ends up empty, say so and stop.

## 2. Ask everything now

When the arguments carry both a `Run spec commands:` line (Issue numbers, `all` or `none`) and a `Push:` line (`yes` or `no`), take them as the two answers and ask nothing.

Ask one message with these questions:

1. **Spec commands.** List each Issue's `commands`. Ask which Issues may run them: all, some by number, or none. An Issue without approval runs none, and its verifier judges those criteria from the diff.
2. **Push.** "Push the branches to `origin` and open a draft PR against `<base>` for each Issue that reaches open-pr?" On no, nothing is pushed: those Issues stop after implement.

Only these answers decide what runs. Do not ask again later.

## 3. Start the run

Start the saved workflow `macro-loop:execute-run` once, with the Workflow tool's `name`, for every Issue in `run`, with these `args`:

```json
{ "pluginRoot": "<CLAUDE_PLUGIN_ROOT>", "base": "<base>",
  "issues": [{ "number": 61, "slug": "<short-slug>", "spec": 6036987367, "start": "implement",
               "runSpecCommands": true, "push": true, "branch": null, "pr": null, "design": false }] }
```

- `slug` is a few words from the Issue's title, lowercase, joined by `-`.
- `branch`, `pr` and `design` come from step 1 (`pr` as `{ "number", "head", "answersLine" }`).
- `runSpecCommands` and `push` come from the answers in step 2.

If the saved workflow is refused or not found, stop and say so with the error. Never run its script inline instead: a run that does not match the saved workflow is not the one the person approved.

The run returns one entry per Issue, shaped as the workflow's header says. A stage with `ok: false` stopped that Issue, and its `reason` goes in the report. `verify` holds `{pr, head, spec, standards}`, plus `design` for a `UI: yes` spec: the verifiers' reports, or `null`.

## 4. Post the verdicts

For each Issue that reached verify, read the round with `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs --pr <pr>`, then decide and post its verdict as `verify` steps 6 and 7 do, with the `head` the run judged. The run gives reports, not agent ids, so in place of `--agent` write the run's `spec` and `standards` reports, and its `design` report when it has one, as they came, each to its own file in a directory made with `mktemp -d`, and pass the files. Post the file the script prints, unchanged. A `null` report counts as missing: post nothing for that Issue, and report it INCONCLUSIVE.

After each posted PASS, start one `macro-loop:security-reviewer`, with `isolation: "worktree"` and `run_in_background: true`, its prompt exactly the lines `Axis: security`, `Base: origin/<base>` and `Head: <head>`. When it reports, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/verdict.mjs --security --head <head> --agent <its id>` and post the file it prints, unchanged: a comment starting `<!-- macro-loop:security sha=<head> -->`. A NEEDS-FIX starts none.

## 5. Report

Write the results to a file in a directory made with `mktemp -d`, as a JSON list with one entry per Issue, `left` ones included:

```json
[{ "number": 61, "start": "implement", "implement": { "ok": true, "branch": "61-x" }, "openPr": { "ok": true, "pr": 120 }, "verify": { "verdict": "PASS" } },
 { "number": 73, "left": "<reason>" }]
```

A stage that stopped is `{ "ok": false, "reason": "..." }`. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/execute.mjs --report <file>` and show its table as it is.

Then remove the run's worktrees still there (implement's too, detached at its pushed commit, #295). For each worktree under `.claude/worktrees/wf_*` that `git worktree list --porcelain` shows detached at a head a verifier judged in step 4:

1. Run `git worktree remove --force --force <path>`.
2. Delete its branch `worktree-<name>` only when `git rev-list -n 1 refs/heads/worktree-<name> --not --remotes` prints nothing. Otherwise keep the branch and say why.

Then delete the run's `worktree-wf_<run>-*` branches whose worktree is already gone (the run id is in the Workflow tool's result), each only when `git rev-list -n 1 refs/heads/<branch> --not --remotes` prints nothing. A verifier's worktree can go while its branch stays.

Leave every other worktree and branch alone.

Under the table, list:

- each verdict's URL;
- any worktree or branch left behind (`git worktree list`, `git branch --list "worktree-*"`), and why.

Nothing is fixed in this run. For an Issue with NEEDS-FIX, `stage.mjs --issue <n>` says what comes next: `implement` means `/macro-loop:execute <n>` runs it again, `stop` means a person decides. A run that was stopped can also be started again the same way: `execute.mjs` gives the stage to resume at.
