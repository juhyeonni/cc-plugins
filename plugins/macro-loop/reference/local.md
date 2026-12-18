# Local records

How `goal` runs when its records are local: one goal, one record file, one draft PR. `core.md`, labels, trusted comments and verdicts do not apply. Nothing leaves this computer except what step 2's approval names.

"Local" is where the records go. It never means that no PR is opened.

`<dir>` is `dir` from `records.mjs`. Each Bash call is one command, run as written: no `;`, `&&`, `cd` or added `echo`.

## 1. Settle

Read the code first. Until the person approves step 2, change nothing but the record and run none of the project's code.

Look up whatever code, docs or the web can answer. Ask the person only what blocks the work and only they can decide: behavior, scope, priority, or a one-way door (a public interface, a data format, an irreversible deletion, weaker security). Ask it all in one message, each with a recommended answer. With nothing to ask, go on. Settle the rest yourself and write it as a decision with its reason.

## 2. Spec and approval

Write `<dir>/<YYYY-MM-DD>-<slug>.md`. Never overwrite another record.

```markdown
# <goal>

Stage: spec
Branch: <branch, or none>
Start: <HEAD sha, or none>
Changed before the start: <paths from git status, or none>
PR: none

<!-- macro-loop:spec -->
## Spec

**Goal:** ...

## Tasks

## Results (self-checked)

## Notes
```

The spec has the sections, the `check:` forms and the rules of `${CLAUDE_PLUGIN_ROOT}/skills/spec/WRITING-RULES.md`, so it can be posted on an Issue as it is. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs <record>` and close each gap in `uncovered` and `guardSuspects`.

How the run ends is `end` in the output of `records.mjs --use local`. Never work it out yourself:

| `end` | Put in `Approves:` | Say with it |
|---|---|---|
| `pr` | a push and one draft PR | nothing more |
| `ask` | a push and one draft PR | "This includes a draft PR. Say `commits only` to leave it out." |
| `body` | nothing leaves this computer | the PR's text will be shown and nothing pushed, because of `why`; offer no PR |
| `commits` | nothing leaves this computer | nothing more |

The person saying "no PR" makes it `commits`. The size of the change does not matter, and you recommend neither.

Show the spec, and under it what a yes approves:

```text
Goal: every test and cmd criterion in <record> is met, with its command and output shown in this conversation, <the work is committed | the work is committed and the PR's text is shown | the draft PR is open>, and the record's `Branch:`, `PR:` and `Stage: <done | done | merge>` lines are written and shown.
Approves: running the spec's commands and the project's tests, commits on <branch>, <the words from the table>.
```

Wait for the answer. On a yes, call the `set_goal` tool with the `Goal:` and `Approves:` lines and end the turn: the session then goes on by itself until the goal is met. Without that tool, show the same two lines as one `/goal` message ending in "Or 20 turns have passed." for the person to send. Nothing else is approved: an Issue, a comment or a label needs its own yes.

A question the person has to answer stops the goal. After the answer, if tasks are left, call `set_goal` again with the same lines.

Outside git, offer `git init`. On a no, go on without commits or a PR.

A decision or criterion that turns out wrong is not yours to change: show the new wording and wait.

## 3. Tasks

Set `Stage: implement`. Under **Tasks**, write one line per task, in order:

- `- [ ] T1. <behavior> (AC1, AC3)`
- `- [ ] T2. <behavior> (AC2) · after T1`
- `- [ ] T3. Run the project's tests (AC4)`

One task per behavior that could be committed alone, with the criteria it meets: two things the person asked for are two tasks, even in one file. Its tests are part of it, never a task of their own. Every `test` and `cmd` criterion is named by a task; one that guards existing behavior can go with the last. A `manual` one is named by none: it goes to the PR for the person.

With two or more behavior tasks, the person watches the work in Claude Code's task list, if the session has `TaskCreate` (load it with ToolSearch when it is deferred). Before changing any code, create one task per line, with the line's text as its subject, and set `addBlockedBy` for each `after`. Set a task to `in_progress` when you start it and to `completed` only when you tick its line. The record stays the source.

## 4. Build and test

On the default branch, make a branch first, and write it on the `Branch:` line. Take one task at a time, and tick its line when it is done.

- For each behavior: write its tests, run them and see each new one fail for the missing behavior, implement, run them again, then commit tests and code together. A file that does not load shows nothing: for a function that does not exist yet, add an empty one first. A new test that passes already checks nothing, unless its criterion is marked `(guards existing behavior)`.
- The project's tests pass at every commit. Add the task's own files by path, never `git add -A`. If a task needs a file listed under **Changed before the start**, stop and ask.
- Never `git stash`, `git reset` or `git checkout -- <file>`: the person's own changes may be in the tree.
- A failed check goes back to implementation. Never weaken a check or a test to make it pass.
- Under the `## Results (self-checked)` heading, never under **Notes**, give each criterion `met` with the command and the line that shows it, `unmet` with the error, or `manual` with what to look at. Show the same here.
- An idea outside the spec is one line under **Notes**. Do not build it.

## 5. Ship check

After the last change, run every check and the project's tests again. Ship only when all of these hold:

- every `test` and `cmd` criterion is `met`;
- the project's tests pass, and any that failed at the start are named;
- `git diff <Start>...HEAD` holds nothing the spec does not ask for;
- no question is open, and nothing from before the start is committed.

Otherwise go back to step 4, or stop and say what is in the way.

## 6. Draft PR

When the approval named commits only, set `Stage: done` and go to step 7.

Otherwise read `${CLAUDE_PLUGIN_ROOT}/skills/open-pr/SKILL.md` with the Read tool, and write the body with every section of the template in its step 4, into `<record's name>.pr.md` beside the record. These differences apply:

- the repo's own PR template wins over that one;
- a `Closes #<n>` line only for an Issue the person named;
- nothing about the record or the spec, which a reviewer cannot see;
- each `manual` criterion goes under **Review focus**.

Then run this on the file, and rewrite each line it prints that speaks of the record or the spec, until none does:

```text
grep -nE "[Nn]ot in (the )?spec|[Ll]ocal record|\.macro-loop|\b(AC|D)[0-9]+\b" <file>
```

Last, by what the approval named:

- **The PR's text only:** show the whole file in a code block. Push nothing, set `Stage: done`, and say the person opens it.
- **A push and one draft PR:** push, and open the draft with that file by step 5 of `open-pr`. Past about 400 changed lines, or when a part must ship or be reverted alone, propose a split before pushing. Set `Stage: merge` and the `PR:` line.

Never merge and never mark the draft ready.

## 7. Report

Give each criterion's result and evidence, the PR or branch, and the record's path. Call the result **self-checked**, never PASS or verified. List the ideas under **Notes**.

Never start a reviewer on your own. When asked, start one general-purpose subagent with exactly this prompt, and add its findings to the record under `## Review`:

```text
Review a change against its acceptance criteria. For each criterion answer met, unmet or cannot tell, with file:line evidence. Then list bugs the change introduces. Change no file.
Diff: git diff <Start sha>, plus the untracked files from git ls-files --others --exclude-standard
Not part of the change: <Changed before the start>
Criteria:
<the criteria lines>
```

## Resume

With no goal given, list the records whose `Stage:` is not `merge` or `done`, with stage, ticked tasks and branch, and ask which one.

Given a record, compare its ticked tasks with `git log` on its branch and correct the record first. At `Stage: spec`, go on at step 2. Otherwise ask for the approval again as in step 2, since it does not carry over to a new session, and go on at the first task not ticked. A record with `Status: open` in place of `Stage:` came from `quick`: its criteria are approved, so go on at step 3.
