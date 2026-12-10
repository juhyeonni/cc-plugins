---
name: clear
description: Delete handoff files written by /baton:handoff.
disable-model-invocation: true
---

# Clear

Delete handoff files, only `*.md` in `<dir>`. `node ${CLAUDE_PLUGIN_ROOT}/scripts/handoff-dir.mjs` prints `<dir>`; with `--list` it prints each file as `path<TAB>title<TAB>branch`, the current branch's first, then newest first.

1. Target: the file the user named, or all if they said "all". Otherwise show that list and ask which (AskUserQuestion: first listed, all, cancel).
2. Show the exact paths. Delete only after confirmation, unless the user already named them or said "all".
3. `rm` those paths only, as absolute paths; never glob outside `<dir>/*.md`, never `cd`. Then `rmdir "<dir>"` with the absolute path (never `rmdir .`); it fails harmlessly if files remain.
4. Report what was deleted, or that nothing matched.
