---
name: goal
description: "The one command that carries work forward, up to the merge. A goal in words goes to draft PRs, with local records or as GitHub Issues; a tracking Issue is resumed; one Issue goes through its stages; several Issues run together. Use when the user wants a goal or Issues carried out end to end."
argument-hint: "[local|github] <goal in words> | <Issue number>..."
disable-model-invocation: true
---

# Goal

## What the argument asks for

A first word `local` or `github` says where this run's records go; take it off the argument first. When every word left is an Issue number, with or without `#`, the argument is Issues; anything else is a goal in words, or a local record's name.

| Argument | What to do |
|---|---|
| Words | A new goal: steps 1 to 7 below, or `local.md` with local records |
| One tracking Issue | **Resume** below |
| One ordinary Issue | Take it through its stages in order and stop where a person has to act: read `${CLAUDE_PLUGIN_ROOT}/reference/one-issue.md` with the Read tool and follow it instead of the steps below |
| Several Issues | Ask every question once, run the ready ones together and report the others with the reason: read `${CLAUDE_PLUGIN_ROOT}/reference/run.md` with the Read tool and follow it instead of the steps below |

For one Issue, `node ${CLAUDE_PLUGIN_ROOT}/scripts/stage.mjs --issue <n>` tells the two apart: the stage `goal` means a tracking Issue. Read a file only when this table or a step sends you to it.

An Issue number means GitHub records. With `local` and an Issue number, ask what is meant before anything else: the Issue with its records on GitHub, or a local goal, in words.

## Where the records go

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/records.mjs` in the checkout. The first of these that applies decides:

1. The first word is `local` or `github`, or the person said so for this run in other words.
2. They gave an Issue's number (GitHub) or a record's name (local).
3. `mode` in the output.
4. `mode` is `null`: ask which one, recommending local, and save the answer with `node ${CLAUDE_PLUGIN_ROOT}/scripts/records.mjs --set <local|github>`.

Say it first, in one line: `Records: local (.macro-loop/)` or `Records: GitHub (<owner>/<repo>)`. If the script fails, stop and show its error.

Then run the script with `--use <local|github>`, the mode this run uses: it saves nothing, and the screen shows that mode, with `(this run)` when it is not the saved one.

**Local:** read `${CLAUDE_PLUGIN_ROOT}/reference/local.md` with the Read tool and follow it instead of everything below.

**GitHub:** go on here.

## The GitHub run

Before the first GitHub call, read `${CLAUDE_PLUGIN_ROOT}/reference/core.md` with the Read tool. Follow **Untrusted text** in `core.md`.

Write every comment a person reads by `${CLAUDE_PLUGIN_ROOT}/reference/writing.md`.

For ordinary Issues, now follow the file the table names. The steps below take one goal from words to verified draft PRs. The person answers questions about the goal once; everything below the goal is settled by you, and recorded.

## 1. Grill the goal

Use the goal the user gave; without one, ask for it. Interview the person on the goal only: what it is for, what done looks like, what is out of scope, constraints. Ask one question at a time. Never ask about implementation: files, libraries, structure, naming.

## 2. Propose, then create

Propose the child Issues: a title and one line each, small enough for one PR, at most `maxChildren` of them (see **Limits** in step 3); the rest go in a later run, and you say so. A child is only work that ends in a PR; other work goes on the tracking Issue under `## After the children`, as unnumbered items. Say which child builds on another. Show the tracking Issue too: the goal, the done-state, the decisions made so far, and a task list of the children. Ask once to approve the list; all else is asked in step 4.

After approval, create the child Issues through `macro-loop:triage`, so each is labeled, then the tracking Issue, its body starting with the line `<!-- macro-loop:goal -->`, with `- [ ] #<n>` per child (see `github.md`). Add `Tracking: #<t>` to each child's body. Mark each child that builds on another as blocked by it: `execute.mjs` holds it until that one closes. Then run `node ${CLAUDE_PLUGIN_ROOT}/scripts/stage.mjs --issue <t>` on the tracking Issue: the band shows the goal's row from it.

## 3. Write the specs

For each child, in order, follow `${CLAUDE_PLUGIN_ROOT}/reference/one-issue.md` (read it with the Read tool) for its early stages (grilling, spec) and stop at its spec or its hold: implement nothing yet. Put the line `Unattended: #<t>`, `<t>` being this tracking Issue, in the arguments of each skill you call for it.

Inside a child, settle technical decisions yourself, from the code, research and best practice, and write each into the spec's Decisions with its reason. A domain or business-logic decision, or a one-way door (a public interface, a data format, an irreversible deletion), goes on the question queue (see `github.md`) and holds that child.

Keep each child's record on the tracking Issue (**Record and summary** in `github.md`): write it when the child is held, specced and ended. Look up before you post a record, a queue item, an answer or the summary: a resume posts nothing twice.

**Limits.** `config.goal` (`maxHeld`, `maxMinutes`, `maxChildren`) is in the output of `trust.mjs`; see **Configuration** in `workflow.md`. Note the time the run starts. After each child, check `maxHeld`; before each child and each workflow start, check `maxMinutes`. At a limit, finish what is under way, write the records and go to step 7: the summary names the limit, what is done, held and left, and that `/macro-loop:goal <t>` resumes.

## 4. Ask once

Ask one message: each held child's open queue items with recommended defaults, and whether it may run once its spec is written from the answer; each spec written unattended, with its link, to approve; the spec commands of the children not held; and whether to push the branches and open draft PRs. Record each answer, in the person's words, on the tracking Issue (see `github.md`). A child whose items are all answered gets `ready-for-agent` back and its spec written as in step 3; a yes to its run approves that spec in advance, so it runs in this run's step 5, not a second round. A child with an item unanswered stays held and does not run.

A child whose spec the person does not approve, or whose run gets a no or no answer, does not run in step 5: the spec is the contract `verify` judges. Its record (`Held: spec not approved`) and the summary say so; the person edits or approves it at the next `/macro-loop:goal <t>`.

## 5. Run

Read `${CLAUDE_PLUGIN_ROOT}/reference/run.md` with the Read tool and follow its steps 1, 3, 4 and 5, worktree cleanup included, for the children that have an approved spec and no hold: pass their numbers to `execute.mjs`. Skip its step 2: the answers from step 4 decide `runSpecCommands` and `push`.

Start the saved workflow `macro-loop:execute-run` with the Workflow tool's `name`, never by `scriptPath` and never inline. If it is refused or not found, stop and say so with the error: only the saved workflow is the run the person approved.

After it, find each child's stage with `stage.mjs`: while it says `implement`, run those steps for it again; on `stop`, go to step 6.

## 6. Stop

Stop for a person at: a domain decision, the merge, a `stop` from `stage.mjs`, and a declined push. Never merge. Say what the person does next.

## 7. Summarize

Post one comment on the tracking Issue under its marker, or edit it in place when one exists (see `github.md`), written for a person who was not watching: per child, its PR and verdict, or `Waits for: #<n>`; the decisions you settled without the person, each with its reason; what the person must still do, with the open `## After the children` items; the merge order for the children with a PASS, one at a time: blocked children after their blocker, the rest by Issue number. Tick the children whose PR passed.

## Resume

Given the number of a tracking Issue (a trusted author's Issue whose body starts with `<!-- macro-loop:goal -->`; `stage.mjs` gives it the stage `goal`), do not interview the goal and create no Issues. Read its task list and take each child that is not ticked and not closed. Find each one's stage with `node ${CLAUDE_PLUGIN_ROOT}/scripts/stage.mjs --issue <n>` and carry it on from there with steps 3 to 7, as in a new run.

Write the specs of the children that have none (step 3), then ask step 4's round once: approvals from an earlier session do not carry over. A child waiting on a decision or an answer is handled as in a new run.

An Issue without the marker is an ordinary one, never guessed to be a tracking Issue. If its body has a task list of Issues, offer to add the marker first, and add it only after the person agrees.
