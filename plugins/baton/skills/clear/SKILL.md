---
name: clear
description: Delete handoff files written by /baton:handoff. Use when the user says "clear handoffs", "delete the handoff", "핸드오프 지워줘", "핸드오프 정리", or types /baton:clear.
---

# Clear

Delete handoff files. Only `*.md` files in `<dir>`, from `echo "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/handoffs/$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /_nogit/x)")")"`.

1. If the user named a file or said "all", that is the target. Otherwise list the candidates (newest first, with each title line) and ask which to delete (AskUserQuestion; options: the newest, all, or cancel).
2. Before deleting, show the exact paths. Delete only after the user confirms, unless they already named those paths or said "all".
3. Delete with `rm` on those paths only. Never use a glob outside `<dir>/*.md`. Remove `<dir>` if it is now empty.
4. Report what was deleted. If nothing matched, say so.
