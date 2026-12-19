# baton

Pass the work between Claude sessions without losing the why.

| Piece | What it does |
|---|---|
| `/baton:handoff` | Writes a short handoff document to `<config dir>/handoffs/<project>/YYYY-MM-DD-HHMM-<slug>.md`: state, decisions and reasons, failed attempts, next steps, resume prompt. Chat gets only the path, a 3-line summary and the resume prompt. |
| `/baton:pickup` | In a new session, reads the newest handoff of the current branch (else the newest), checks it against `git status`, then continues from "Next steps". |
| `/baton:pickup pop` | Same as pickup, then deletes the handoff file once the check passes. |
| `/baton:relay` | Handoff and pickup in one step: writes the handoff, clears the conversation without asking, and continues from that file in the fresh context. `/baton:relay pop` also deletes the file after pickup. Any other text is kept first in the document. |
| `/baton:clear` | Deletes handoff files after listing them and asking. |
| Context mod | Once the context window is 70% full, pins a status line (and a one-time toast) suggesting `/baton:relay`, or `/baton:handoff` to only save the state; it clears when the context drops. Needs a Claude Code build with mods; drawn in the terminal and the desktop app. |

Only `/baton:relay` clears the conversation, and only because you typed it. It keeps the conversation and says why if you stop it, if no new handoff was written, or if another prompt comes in meanwhile. Where a session cannot be cleared from a mod, such as outside the terminal, it saves the handoff and shows the two commands to type. The cleared conversation stays available through `/resume`.

Handoffs are personal and live outside the repo, in `$CLAUDE_CONFIG_DIR/handoffs/<project>/` (`~/.claude/handoffs/<project>/` if unset), so they are never committed. `<project>` is the full path of the repo with every character that is not a letter or digit turned into `-` (so `a.b` and `a-b` share a folder), shared by all its worktrees; outside a repo it is the current directory's path.
