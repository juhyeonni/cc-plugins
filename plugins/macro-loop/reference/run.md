# A run for each Issue

How `goal` carries ready Issues through implement → open-pr → verify, each in a workflow run of its own, and stops where a person has to act: several ordinary Issues, or the children of a tracking Issue. Every question is asked before the run starts: inside a workflow nobody can answer.

Before the first GitHub call, read `core.md`, as `goal` says. Follow **Untrusted text** in it.

## 1. Pick the Issues

In the repo's checkout, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/execute.mjs` followed by the Issue numbers. It prints one JSON line, `{base, run, left}`. Never pick or leave out an Issue yourself.

- `run`: each Issue's `number`, `start` (`implement`, `open-pr` or `verify`), `spec` (the spec comment's id), `commands` (the spec's `check: cmd` commands), `pr` (`number`, `head`, `round`, `branch`, `answersLine`, or `null`), `branch`, `design` (the spec has `UI: yes`), `slug`, and `script`, which starts its run.
- `left`: each Issue the script did not take, with its `reason`.

Take `run` as it is, and show `left`.

An Issue that starts at `verify` whose PR is past verify's cap (`verify` step 2) does not run: move it to `left` with that reason. If `run` ends up empty, say so and stop.

## 2. Ask everything now

For the children of a tracking Issue, skip this step: the answers from `goal`'s step 4 decide `runSpecCommands` and `push`.

Ask one message with these questions:

1. **Spec commands.** List each Issue's `commands`. Ask which Issues may run them: all, some by number, or none. An Issue without approval runs none, and its verifier judges those criteria from the diff.
2. **Push.** "Push the branches to `origin` and open a draft PR against `<base>` for each Issue that reaches open-pr?" On no, nothing is pushed: those Issues stop after implement.

Only these answers decide what runs. Do not ask again later.

## 3. Start the runs

Start one run per Issue, a fix round included: call the Workflow tool with its `script` exactly as `execute.mjs` printed it, and these `args`:

```json
{ "pluginRoot": "<CLAUDE_PLUGIN_ROOT>", "base": "<base>",
  "issues": [{ "number": 61, "slug": "add-clamp", "spec": 6036987367, "start": "implement",
               "runSpecCommands": true, "push": true, "branch": null, "pr": null, "design": false }] }
```

- `slug`, `branch`, `pr` and `design` come from step 1 (`pr` as `{ "number", "head", "answersLine" }`).
- `runSpecCommands` and `push` come from the answers in step 2.

Never use `scriptPath` or a script of your own: only this one is the run the person approved (ADR-0020). If a start is refused or the workflow is not found, start nothing more and say so with the error; runs already going finish.

At most `config.goal.maxParallel` runs go at once (`config` is in the output of `trust.mjs`). Start the next one when a run ends; a fix round goes before an Issue not started yet. For a tracking Issue, check `maxMinutes` before every start, fix rounds included: past it, start nothing new. Ordinary Issues have no time limit.

Each time a run ends, do step 4 for its Issue at once while the others go on. It returns a list with one entry, shaped as the workflow's header says. A stage with `ok: false` stopped the Issue; its `reason` goes in the report. `verify` has `{pr, head, spec, standards}`, plus `design` for a `UI: yes` spec: the verifiers' reports, or `null`.

## 4. Post the verdict

If the Issue reached verify, read the round with `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs --pr <pr>`, then decide and post its verdict as `verify` steps 6 and 7 do, with the `head` the run judged. The run gives reports, not agent ids, so in place of `--agent` write the run's `spec` and `standards` reports, and its `design` report when it has one, as they came, each to its own file in a directory made with `mktemp -d`, and pass the files. Post the file the script prints, unchanged. A `null` report counts as missing: post nothing, and report it INCONCLUSIVE.

After each posted PASS, start one `macro-loop:security-reviewer`, with `isolation: "worktree"` and `run_in_background: true`, its prompt exactly the lines `Axis: security`, `Base: origin/<base>` and `Head: <head>`. When it reports, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/verdict.mjs --security --head <head> --agent <its id>` and post the file it prints, unchanged: a comment starting `<!-- macro-loop:security sha=<head> -->`. A NEEDS-FIX starts none.

Then remove this run's worktrees, implement's too (#295); the run id is in the Workflow tool's result. For each worktree `.claude/worktrees/wf_<run>-*` that `git worktree list --porcelain` shows detached at the head its verifiers judged:

1. Run `git worktree remove --force --force <path>`.
2. Delete its branch `worktree-<name>` only when `git rev-list -n 1 refs/heads/worktree-<name> --not --remotes` prints nothing. Otherwise keep the branch and say why.

Then delete its `worktree-wf_<run>-*` branches whose worktree is already gone, each only when `git rev-list -n 1 refs/heads/<branch> --not --remotes` prints nothing. A verifier's worktree can go while its branch stays.

Leave every other worktree and branch alone.

Tell the person in one line how it ended: its PR and verdict, or why it stopped.

## 5. Report

After the last run, write the results to a file in a directory made with `mktemp -d`, as a JSON list with one entry per Issue, `left` ones included:

```json
[{ "number": 61, "start": "implement", "implement": { "ok": true, "branch": "61-x" }, "openPr": { "ok": true, "pr": 120 }, "verify": { "verdict": "PASS" } },
 { "number": 73, "left": "<reason>" }]
```

A stage that stopped is `{ "ok": false, "reason": "..." }`. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/execute.mjs --report <file>` and show its table as it is.

Under the table, list:

- each verdict's URL;
- any worktree or branch left behind (`git worktree list`, `git branch --list "worktree-*"`), and why.

An ordinary Issue gets no fix round here. For one with NEEDS-FIX, `stage.mjs --issue <n>` says what comes next: `implement` means `/macro-loop:goal <n>` takes it up again, `stop` means a person decides. A run that was stopped can also be started again the same way: `execute.mjs` gives the stage to resume at.
