---
name: pickup
description: Continue work from a handoff document written by /baton:handoff, in a new session. Finds the latest handoff, checks it against the repo, then starts at "Next steps". Use when the user says "pick up", "resume the handoff", "continue from the handoff", "이어서 작업", "핸드오프 이어받기", or types /pickup. With the argument `pop`, delete the file after taking it over.
---

# Pickup

Take over work from a handoff document and carry on, without trusting it blindly.

## Steps

1. **Find the file.** Use the path the user gave. Otherwise take the newest `*.md` in `<dir>`, from `echo "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/handoffs/$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /_nogit/x)")")"`. If there are none, say so and stop.
2. **Read it fully**, including "Decisions and why" and "Tried and failed". Do not redo a decision or retry a failed attempt unless something has changed.
3. **Check it against reality.** Run `git branch --show-current`, `git status --short`, `git log --oneline -5` and compare with the header and "Current state". Check that the files in "Files and commands" exist and run the "Check" command if it is safe and read-only.
4. **Report in at most 5 lines:** the goal, where it stands, any mismatch you found, and the step you are about to take.
5. **Continue.**
   - No mismatch: start "Next steps" #1.
   - Mismatch (different branch, unexpected changes, a missing file, a failed check): say what differs and ask which to trust before touching anything.
6. Anything marked `(unverified)` in the document is a lead, not a fact. Verify it before relying on it.

## pop

If the user passed `pop` (`/baton:pickup pop`): after step 4, when there is no mismatch, delete the handoff file you read (`rm <path>`) and say so in the report. With a mismatch, keep the file until the user decides. Without `pop`, never modify or delete the file.

When the session ends, write a new handoff with `/baton:handoff`.
