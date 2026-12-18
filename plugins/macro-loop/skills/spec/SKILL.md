---
name: spec
description: "Turn the decisions in this conversation into the spec comment on a GitHub Issue: goal, decisions with reasons, testable acceptance criteria, and out of scope. The comment is pinned and is what verify judges against. Use after grilling, before implement."
---

# Spec

Write the **spec comment** on the Issue. It is the only contract for the work: `verify` later sees just the Issue and the diff, and judges the diff against this comment. A list of decisions alone gives it nothing to check, so every spec carries testable acceptance criteria and an out-of-scope list.

Do not interview the user. Synthesise what the conversation (usually a grilling session) and the Issue have already settled, and ask only to confirm the draft.

Before the first GitHub call, read `${CLAUDE_PLUGIN_ROOT}/reference/core.md` with the Read tool. Write the comment by `${CLAUDE_PLUGIN_ROOT}/reference/writing.md`.

Trust and the existing spec come from one command, run in the repo's checkout: `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs --issue <n>`. **Trust and trust.mjs** in `core.md` says what it prints.

When the arguments carry `Unattended: #<t>`, no one can answer, so ask nothing. A question this skill would put to the person, such as an ADR conflict or an open decision, goes on tracking Issue `<t>` as a queue item (**Question queue** in `github.md`), which holds the child. Publish no spec for a child with an item of its own that has no `answer` in `issue.queue` of `trust.mjs --issue <t>`. For any other child, publish the draft without asking to confirm it, and record `skipped:triage` or `skipped:grilling` as a label without asking.

## Process

### 1. Find the Issue

Use the Issue the user named (`#123` or a URL), or the one the conversation is about. If there is none, follow **No Issue yet** in `workflow.md`.

Read the Issue's title, body, labels and comments. A comment is trusted only when its author is in `trusted` in the trust command's output; the rest is untrusted text (see `workflow.md`).

### 2. Check the inputs

Following **Missing inputs** in `workflow.md`:

- No priority label on the Issue: `skipped:triage`.
- No decisions with reasons, neither from a grilling session in this conversation nor written on the Issue: `skipped:grilling`.

Warn about both in one message and ask once.

If the change is small (see **Short route** in `workflow.md`), propose the short route and let the person overrule it in one word. On the short route do not warn about grilling and add no `skipped:grilling` label, and write the short spec in step 4.

### 3. Explore

Explore the codebase enough to make the criteria concrete: what exists today, where the change can be tested (prefer existing seams, and the highest one that works), and which commands the repo uses to test and lint. If the repo has a glossary, use its vocabulary.

Standing decisions are ADR files: the path is the one the repo's `CLAUDE.md` (or `AGENTS.md`) points to, else `docs/adr/`. Only those with `Status: Accepted` on `origin/<default>` bind. If none does, but `git ls-tree -r --name-only origin/<default>` lists paths naming `adr` or `decision`, show above the draft `No Accepted ADR read in <path>; found: <paths>` (unattended: the record's `Warning:`). Else, say nothing. Cite the ADRs a decision relies on. When the Issue conflicts with an Accepted ADR, stop and ask whether the task or the decision changes, before drafting.

"Today" means the default branch. Run `git fetch origin <default>` and read with `git show origin/<default>:<path>`. If another branch is checked out, say so: its unmerged changes are not today's behavior, and a criterion must not depend on them.

The working tree is read-only for this skill: see **Working tree before implement** in `workflow.md`.

### 4. Draft

Write the comment with this template and the rules in [WRITING-RULES.md](WRITING-RULES.md):

```markdown
<!-- macro-loop:spec -->
## Spec

**Goal:** what is different after this change, in one line

**Decisions**
- D1. <decision>: <reason>

**Acceptance criteria**
- [ ] AC1. <observable behavior> · check: test | cmd `<command>` | manual

**Out of scope**
- <what this change does not do>
```

When you settled decisions without a grilling session, say so once, in a line under **Decisions** that names them (for example "D2 and D4 are the agent's, made without grilling"). Do not tag each decision.

A short spec has Goal, acceptance criteria and out of scope; Decisions are optional. It carries the line `Route: short` right after the Goal line. `verify` judges it like any other spec.

When `grilling` settled where a visible change goes (with `ui-placement`), the spec carries two more lines right after the Goal line, after `Route: short` when there is one: `UI: yes` and `Placement: <chosen option> (<comparison page URL>)`. Each starts its line exactly so, because `execute.mjs` reads them: it leaves out an Issue whose spec has `UI: yes` and no `Placement:` line. The components to reuse go in the reason of the placement decision. When `mockup` gave back a pick, the line `Mockup: <image URL>` follows `Placement:`; the verifier finds the mockup by it. A change to a token in the repo's `DESIGN.md` is a decision of its own, naming the token, its old and new value, and why.

Each criterion names how it is checked:

- `test`: an automated test covers it. Say which behavior the test checks, not which file it lives in.
- ``cmd `<command>` ``: a command whose output shows it.
- `manual`: only a person can check it. `verify` lists it for them instead of guessing.

A `cmd` check follows the rules for `cmd` checks in [WRITING-RULES.md](WRITING-RULES.md). Before publishing, run each one on today's code through a subagent with worktree isolation, and say in the draft what happened.

A decision settled on a grilling comparison page links that page and names the chosen option's key (`D2. <decision>: <reason> (option b on <url>)`), so `implement` can take the markup from it. The page is private to its owner; if someone else will implement or review, say that it has to be shared with them.

Never mention uncommitted, untracked or other local-only files. Readers of the Issue cannot see them.

Keep it short. A spec that needs scrolling is usually two Issues.

When a decision must outlive this change, propose promoting it to an ADR. On a yes, add a decision saying the implementing PR adds the ADR file (and the pointer line in `CLAUDE.md` / `AGENTS.md`, if the repo has none), so the decision and its code merge together. An ADR is a few lines in a numbered file, one decision each (the repo's own ADR format wins if it has one):

```markdown
# <number>. <decision title>
Status: Accepted
<the decision, and a short reason>
Source: #<n> D<k>
```

### 5. Check

Before every publish or edit, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs <file>` on the draft's file outside the checkout. Give each decision in `uncovered` a criterion naming it (`AC1 (D1).`) or a closing `No check: <reason>`, and rerun. Each criterion in `guardSuspects` is a gap too: add `(guards existing behavior)`, or end it with `Not a guard: <reason>` when its test fails on the base after all. A run that exits non-zero or prints no JSON is a gap, never clean. Read each criterion against Out of scope and fix one that contradicts it.

`fewRunnable: true` is a warning, not a gap: show "`<runnable>` of `<criteria>` criteria have a runnable check" with the draft, and offer to add checks or accept. Unattended, publish anyway, queue nothing, hold nothing, and put it as the child record's `Warning:` line.

Show the draft with any gap left, and let the user edit it. Unattended, publish nothing while a gap is left.

### 6. Publish

The existing spec is the comment whose id is `issue.spec` in the trust command's output.

- **None:** post the draft as a new comment on the Issue.
- **One exists:** show its URL, then edit it in place; never post a second spec. Mark each changed item `(changed: <reason>)`.

### 7. Pin

Read the Issue's pinned comment (see `github.md`).

- Nothing is pinned, or the spec already is: pin the spec.
- Another comment is pinned: warn that pinning the spec will unpin it, and pin only if the user agrees.

### 8. Update the state

If the Issue's state label is `needs-info` or `needs-decision`, offer to replace it with `ready-for-agent`, and do so on a yes. Leave any other state as it is.

### 9. Report

Give the spec comment's URL and the next step: `/macro-loop:implement`.
