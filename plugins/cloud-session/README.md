# Cloud Session

Drive a Claude Code cloud session (claude.ai/code) from your local session, without copying results or answering prompts in the browser by hand.

## What it does

One skill, `cloud-session`, with five steps:

- **create**: start a cloud session with a task; you get its id and URL.
- **send**: send a follow-up while the session is idle. It refuses while a question or permission prompt is pending.
- **watch**: wait for the next reply, question, permission prompt or idle state, through Claude in Chrome on the session page. No sleep, no polling.
- **answer**: click the option or button you named. The agent never chooses one for you.
- **result**: read a short result from the page or the run log; a long one comes back as a GitHub comment whose first line is `<!-- cc-result:<nonce> -->`, written by your own login.

## Requirements

- Claude Code CLI 2.1.333 or later (`claude --cloud`)
- Claude in Chrome, signed in to claude.ai
- `gh` CLI, for long results

## Not yet

- Browser adapters other than Claude in Chrome
- Attaching interactively with `claude --cloud <id>`
