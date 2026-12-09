---
name: clear
description: Delete handoff files written by /baton:handoff. Use for "clear handoffs", "핸드오프 지워줘", "핸드오프 정리", or /baton:clear.
---

# Clear

Delete handoff files, only `*.md` in `<dir>`: `node ${CLAUDE_PLUGIN_ROOT}/scripts/handoff-dir.mjs`.

1. Target: the file the user named, or all if they said "all". Otherwise list candidates (newest first, with title line) and ask which (AskUserQuestion: newest, all, cancel).
2. Show the exact paths. Delete only after confirmation, unless the user already named them or said "all".
3. `rm` those paths only; never glob outside `<dir>/*.md`. Remove `<dir>` if empty.
4. Report what was deleted, or that nothing matched.
