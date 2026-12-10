# Side Conversations

Ask side questions about the current session in a pane that stays open, with follow-ups and several threads.

## Use

| Action | How |
|---|---|
| Open the pane | `/side`, or `/side <question>` to ask right away |
| Ask or follow up | Type in the pane and press `Enter` |
| New thread / delete thread | Click `+` / the `×` on the current tab |
| Delete all threads | Click `clear` |
| Switch threads | Click a tab (or `1`–`9` outside the input) |
| Back to the main prompt | `Esc`; the pane stays open |
| Return to the pane | Click it, or `Ctrl+X Tab` |
| Close the pane | Click its close mark, or `Ctrl+X x` |

## How it works

Each question is a `$.model.fork`: the main thread's last request plus your question. A thread's last 12 exchanges are sent along, so follow-ups work. Nothing is added to the main conversation, and threads do not see each other.

## Limits

- No tools: answers come from what is already in the session's context.
- While the main session is mid-response, the fork sees only what was last sent to the model.
- Threads last for the session only.
- Each question costs tokens, like any request over the session's context.

## Install

Add the marketplace first (see the [repo README](../../README.md)), then:

```
/plugin install side@juhyeonni
```
