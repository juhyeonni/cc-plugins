---
name: relay
description: Hand off and pick up in one step. Writes a handoff document, then the conversation is cleared and the work continues from that document. Argument `pop` deletes the file after takeover.
argument-hint: "[pop] [what must be kept]"
disable-model-invocation: true
---

# Relay

Write the handoff document; baton's mod does the rest once this turn ends: it clears the conversation and runs `/baton:pickup` with the file.

1. Read `${CLAUDE_PLUGIN_ROOT}/skills/handoff/SKILL.md` with the Read tool and follow it to the end. `<dir>` in it is what `node ${CLAUDE_PLUGIN_ROOT}/scripts/handoff-dir.mjs` prints. Always write a new file, never over an older one.
2. In the report, give the file's full absolute path: the mod finds the file by it.
3. End the turn there. Don't start the next step, and don't ask anything: what is open goes in the document.

If the document could not be written, say why and give no path. The conversation is then kept.

Arguments: a leading `pop` is for the pickup, not for you. Any other text is something that must be kept: put it first in the document.

Arguments given: $ARGUMENTS
