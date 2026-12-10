---
name: pickup
description: Continue work from a /baton:handoff document in a new session. Argument `pop` deletes the file after takeover.
disable-model-invocation: true
---

# Pickup

Take over from a handoff document without trusting it blindly.

1. **Find it.** The path the user gave, else the first line of `node ${CLAUDE_PLUGIN_ROOT}/scripts/handoff-dir.mjs --list` (`path<TAB>title<TAB>branch`; the current branch's come first, newest first). No output: say so and stop.
2. **Read it fully.** Don't redo a decision or retry a failed attempt unless something changed.
3. **Check it against reality.** Run `git branch --show-current`, `git status --short`, `git log --oneline -5` and compare with the header and "Current state". Confirm the listed files exist; run the "Check" command if safe and read-only.
4. **Report in at most 5 lines:** goal, where it stands, any mismatch, the step you take next.
5. **Continue.** No mismatch: start "Next steps" #1. Mismatch (branch, unexpected changes, missing file, failed check): say what differs and ask which to trust before touching anything.

`(unverified)` items are leads; verify before relying on them.

## pop

With `pop`: after step 4, if there is no mismatch, `rm` the file and say so. On mismatch keep it until the user decides. Without `pop`, never modify or delete it.
