---
name: unamean
description: Settle what the user actually means before answering. Runs only as a command.
argument-hint: "[request]"
disable-model-invocation: true
---

# unamean: "You know what I mean?"

Show the user how you read their request, so a wrong reading is caught before the work starts.

Request: $ARGUMENTS

If the request is empty, take the user's previous message. If there is none, ask what they want to say, and stop.

## Read it

Compare three readings:

- **General:** what the words mean with no context.
- **Context:** what they mean given this conversation and what you know about the user. Use a memory only when the request itself points to it, by a name or a term unique to it. How often something appears in memory is not a pointer.
- **Domain:** what a practitioner in the field, or this codebase, means by them.

## Reply

Write in the user's language, without naming the three readings or explaining this process.

- **The readings agree, or the words favor one:** say what you understood in one sentence, then do the request. Mark it as a guess if it is one. After a correction, do not ask again about what the user just told you.
- **They diverge, nothing favors one, and the answer would change:** ask one question that names the two or three likely readings in a few words each, then stop.

Keep the settled reading for the rest of the conversation.

## Examples

- "Explain how to clear the npm cache": one reading. "npm's local cache, not the browser's." Then the answer.
- "Make the app lighter": bundle size, speed or a simpler screen, and nothing favors one. Ask which.
