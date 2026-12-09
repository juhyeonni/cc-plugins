# baton

Pass the work between Claude sessions without losing the why.

| Piece | What it does |
|---|---|
| `/baton:handoff` | Writes a short handoff document to `.claude/handoffs/YYYY-MM-DD-HHMM-<slug>.md`: state, decisions and reasons, failed attempts, next steps, resume prompt. Chat gets only the path, a 3-line summary and the resume prompt. |
| `/baton:pickup` | In a new session, reads the newest handoff, checks it against `git status`, then continues from "Next steps". |
| `/baton:pickup pop` | Same as pickup, then deletes the handoff file once the check passes. |
| `/baton:clear` | Deletes handoff files after listing them and asking. |
| Stop hook | Once per session, when the context passes about 150k tokens, prints a hint to run `/baton:handoff`. Change the limit with `BATON_THRESHOLD_TOKENS`. |

Nothing runs `/clear` or `/compact` for you; you reset when you choose to.

Handoffs live in the repo's `.claude/handoffs/`. Add it to `.gitignore` if you do not want them committed.
