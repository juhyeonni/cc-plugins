---
name: quick
description: "Take a small task from agreed acceptance criteria to evidence for each one, locally: no Issue, no PR, no verifier. Works with or without a GitHub remote and keeps its record under .macro-loop/."
disable-model-invocation: true
---

# Quick

Agree what done means, build it, show evidence, stop.

This skill stands outside the Issue pipeline: it makes no GitHub call, and `reference/core.md` does not apply. It commits nothing.

The argument is a task, or the name of a record under `.macro-loop/`. For a record whose `Status:` is `open`, read it and go on at step 3: its criteria are already approved. With no argument, list the open records and ask which one, or what the task is.

Each Bash call is one command, run as written: no `;`, `&&`, `cd` or added `echo`. Those stop the run at a permission prompt.

The project root is what `git rev-parse --show-toplevel` prints, or the current folder without git.

## 1. Agree the criteria

Read enough code to make the criteria concrete. Until the person approves, change nothing and run none of the project's code.

Show two or three acceptance criteria. Each is a behavior that can be seen, with its check: a command in backticks, or `manual` with what to look at. Pick a check that fails if the behavior is missing. Approving the criteria approves running those commands and the project's tests.

In a folder without git, offer `git init` in the same message. On a no, go on without a diff.

Ask once for the approval. After that, ask nothing of your own. A criterion that turns out wrong or impossible is not yours to change: show the new wording and wait for approval.

## 2. Open the record

Write `.macro-loop/.gitignore` with the single line `*` if it is missing, so the folder ignores itself. Then write `.macro-loop/<YYYY-MM-DD>-<slug>.md` at the project root, with today's date. Never overwrite another record.

```markdown
# <task>

Status: open
Start: <HEAD sha, or none>
Changed before the start: <paths from git status, or none>

## Criteria

- AC1. <behavior> · check: `<command>` | manual, <what to look at>

## Results (self-checked)

## Notes
```

## 3. Build

Implement the criteria and nothing more. Under **Notes**, write what someone resuming this would need: what is done, what is left, what surprised you.

## 4. Check

After the last change, run every command check, and the project's tests if it has any. Under **Results**, give each criterion one of:

- `met`: the command ran and shows it. Quote the line that shows it.
- `unmet`: it fails, or you could not run it. Quote the error.
- `manual`: only a person can tell. Say what to look at.

Fix an unmet criterion and check all of them again. If it stays unmet, report it as unmet. Never weaken a check or a test to make it pass.

Set `Status: done` when no criterion is unmet or without a result.

## 5. Report

Give each criterion's result and evidence, and the record's path. Call the result **self-checked**: you checked your own change. Never call it PASS or verified. Say that the changes are uncommitted, and that asking for a review starts a fresh-context reviewer.

## Review, only when asked

Never start a reviewer on your own. Without git there is no diff to review: say so.

Start one general-purpose subagent. Its prompt is exactly this, filled in. Add nothing about how you built the change or what your checks showed.

```text
Review a change against its acceptance criteria. For each criterion answer met, unmet or cannot tell, with file:line evidence. Then list bugs the change introduces. Change no file.
Diff: git diff <Start sha>, plus the untracked files from git ls-files --others --exclude-standard
Not part of the change: <Changed before the start>
Criteria:
<the criteria lines>
```

With `Start: none`, the `Diff:` line is `every file in the project`. Report its findings as they are, and add them to the record under `## Review`.
