# Side Conversations

Ask about the work while Claude keeps doing it. Answers stay in a pane you can keep open, and join the main conversation only when you send them.

## Why

In a long session you often need an aside: why a file changed, what a term means, what was decided an hour ago. Asking in the main prompt adds the question and its answer to the context Claude carries for the rest of the task. A new session keeps the context clean but knows nothing about your work.

A side question forks the current session instead: it knows what the session knows, and leaves no trace in it unless you send an answer over.

## Who it is for

- **New to side questions**: you hold questions back so you don't derail Claude, or you ask them and the main task drifts.
- **Already using `/btw`**: you want the answer to stay on screen, or you follow more than one topic at once.

## `/side` or `/btw`

`/btw` is built into Claude Code and covers a single quick question well. Both keep the question out of the main conversation by default, work mid-response, and have no tools.

| | `/btw` | `/side` |
|---|---|---|
| Where answers show (terminal) | Overlay you dismiss to get back to the prompt | Pane that stays open while you type in the main prompt |
| Follow-ups | One history, newest 20 exchanges | Per thread, last 12 exchanges |
| Separate topics | One history | Separate threads that don't see each other |
| Hand over to an agent with tools | Press `f` | Not supported |
| Copy the raw answer | Press `c` | Not supported |
| Needs | Nothing extra | This plugin and Claude Code with mods |

Use `/btw` for a one-off. Use `/side` when you want to read answers while you work, or keep topics apart. `/btw` details are from the [Claude Code docs](https://code.claude.com/docs/en/interactive-mode#side-questions-with-%2Fbtw) as of December 2026.

## Use

Open the pane with `/side`, or ask right away with `/side <question>`.

```
[ why side…  ×  ]   2: closing   +                clear
```

| To | Where you are | Keys |
|---|---|---|
| Send a question or follow-up | Pane input | `Enter` |
| Send the last answer to the main prompt, as a draft | Pane | `Ctrl+X`, then `s` |
| Go back to the main prompt (the pane stays open) | Pane | `Esc` |
| Return to the pane | Main prompt | `Ctrl+X`, then `Tab` |
| Switch threads | Pane, outside the input | `1`–`9` |
| Close the pane | Pane | `Ctrl+X`, then `x` |

New thread (`+`), delete thread (`×`) and delete all (`clear`, without asking) are buttons in the pane. Closing the pane keeps your threads until the session ends.

Sending adds the thread's last question and answer, quoted, after whatever you have typed in the main prompt, and moves the cursor there. Nothing is submitted until you press `Enter` there.

## How it works

Each question is a `$.model.fork`: the main thread's last request plus your question. A thread's last 12 exchanges are sent along, so follow-ups work. Nothing is added to the main conversation unless you send it, and threads do not see each other.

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
