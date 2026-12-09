---
name: handoff
description: Write the current session's work state into a short, human-readable handoff document, before ending, pausing, or clearing context. Use when the user says "handoff", "hand off", "wrap up the session", "save state before /clear", "핸드오프", "인수인계", "세션 정리", or types /handoff.
---

# Handoff

Write one document a person can read in 1-2 minutes and take over from. A new Claude session reading the same file must be able to continue from it. The goal is not to copy the conversation; keep only what is hard to rediscover.

This skill only writes the document. It does not edit code, commit, `/clear` or `/compact`.

## Steps

1. **Collect facts.** Check, don't recall.
   - In a git repo run `git branch --show-current`, `git status --short`, `git log --oneline -5`.
   - List the files this session created or changed.
   - Note the key commands that were run and whether they passed or failed.
2. **Draft** with the template below. Mark anything you could not confirm as `(unverified)`; never state it as fact.
3. **Save** to `<dir>/YYYY-MM-DD-HHMM-<slug>.md`, outside the repo so it is never committed. Get `<dir>` by running `echo "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/handoffs/$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /_nogit/x)")")"` (it is the same for every worktree of a repo, and `_nogit` outside a repo). Get the time from `date`; the slug is 3 or fewer lowercase English words joined by hyphens. Create the folder if missing.
4. **Report** in chat only: the file path, a 3-line summary, and a one-line resume prompt to paste into a new session. Do not paste the whole document into chat.

## Template

Keep these headings as they are; write the content in the language the user speaks in the conversation.

```markdown
# Handoff: <task name>

- Written: <YYYY-MM-DD HH:MM> / Branch: <branch> / Uncommitted changes: <yes|no>

## At a glance
<3 lines max: what is being done, how far it got, what comes next.>

## Goal
<Why this work exists, 1-2 sentences. Include the done criteria if there are any.>

## Current state
- Done: ...
- In progress: ... (how far, what remains)
- Not started: ...

## Decisions and why
- <decision> - <reason>

## Tried and failed
- <attempt> -> <why it failed>  (so nobody walks the same road again)

## Blocked / open questions
- <item> - who or what has to resolve it

## Next steps
1. <First thing to do, down to the file path or command>
2. ...

## Files and commands
- `path/to/file` - <role in one line>
- Check: `<command>` -> expected result

## Resume prompt
> Read this file and continue from "Next steps" #1. First check that the branch and git status match what is written here.
```

## Rules

- **Human first.** Plain sentences, few abbreviations, explain a hard term once. Aim for at most 5 bullets per section.
- **Length.** About 80 lines. If it runs over, cut by asking "is this hard to rediscover?", not by shortening everything.
- **Keep:** decisions and their reasons, failed attempts, unresolved problems, concrete next actions. **Drop:** what code and git already record, the story of the conversation, chatter.
- **Fact vs guess.** Confirmed things are stated plainly; unconfirmed ones get `(unverified)`. Where possible a next step says "run X; if you see Y it is right".
- **Links, not copies.** Cite issues, PRs, tickets and docs by URL or number; do not paste their content.
- **No secrets.** No tokens, passwords, keys or personal data. If one is needed, say where it lives.
- If the user says something specific must be kept, put that first. Never stop the work to ask.
