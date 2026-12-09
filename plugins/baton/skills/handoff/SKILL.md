---
name: handoff
description: Write the session's work state into a short handoff document before ending, pausing or clearing context. Use for "handoff", "wrap up the session", "save state before /clear", "핸드오프", "인수인계", "세션 정리", or /handoff.
---

# Handoff

Write one document a person can read in 1-2 minutes and a new Claude session can continue from. Keep only what is hard to rediscover, not the conversation. Only write the document: no code edits, commits, `/clear` or `/compact`.

## Steps

1. **Collect facts** (check, don't recall): in a git repo `git branch --show-current`, `git status --short`, `git log --oneline -5`; files this session changed; key commands and whether they passed.
2. **Draft** with the template. Anything unconfirmed is marked `(unverified)`.
3. **Save** to `<dir>/YYYY-MM-DD-HHMM-<slug>.md`. `<dir>` is `node ${CLAUDE_PLUGIN_ROOT}/scripts/handoff-dir.mjs` (same for all worktrees of a repo). Time from `date`; slug is at most 3 lowercase English words, hyphenated. Create the folder if missing.
4. **Report** in chat only: the path, a 3-line summary, a one-line resume prompt. Don't paste the document.

## Template

Keep headings as is; write content in the user's language.

```markdown
# Handoff: <task name>

- Written: <YYYY-MM-DD HH:MM> / Branch: <branch> / Uncommitted changes: <yes|no>

## At a glance
<3 lines max: what, how far, what next.>

## Goal
<Why, 1-2 sentences, plus done criteria if any.>

## Current state
- Done: ...
- In progress: ... (how far, what remains)
- Not started: ...

## Decisions and why
- <decision> - <reason>

## Tried and failed
- <attempt> -> <why it failed>

## Blocked / open questions
- <item> - who or what resolves it

## Next steps
1. <First thing to do, down to the file path or command>

## Files and commands
- `path` - <role>
- Check: `<command>` -> expected result

## Resume prompt
> Read this file and continue from "Next steps" #1. First check that the branch and git status match what is written here.
```

## Rules

- Plain sentences, at most 5 bullets per section, about 80 lines total. Over that, cut what is easy to rediscover.
- Keep decisions with reasons, failed attempts, open problems, concrete next actions. Drop what code and git already record, and the conversation's story.
- Confirmed facts plainly, guesses as `(unverified)`. Prefer next steps like "run X; Y means it is right".
- Cite issues, PRs and docs by URL or number; don't paste them.
- No secrets; say where they live instead.
- If the user says something must be kept, put it first. Never stop the work to ask.
