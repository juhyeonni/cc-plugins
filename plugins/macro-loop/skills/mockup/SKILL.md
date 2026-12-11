---
name: mockup
description: Generate three mockup images per round for an Issue that changes what a person sees, with the image model in .github/macro-loop.json, post them on the Issue, and record the one the person picks as the spec's Mockup line. Without a provider, an API key or a gh that has --attach, ask the person to upload a mockup image instead. Use after ui-placement, when grilling settles a UI: yes Issue, or when a person asks for mockups of an Issue.
---

Give a `UI: yes` Issue a picture of where it is going: generate mockups, post them on the Issue, and hand the picked one to the spec. `grilling` calls this skill right after `ui-placement`. It also runs on its own with an Issue number.

This skill is not a stage. A mockup sets the direction of the screen; image models can break small labels, so it is never a source for exact text.

Before the first GitHub call, read `${CLAUDE_PLUGIN_ROOT}/reference/core.md` with the Read tool. This skill is the one exception to its REST-only rule: it posts images with `gh issue comment --attach`, and nothing else (ADR-0001).

The working tree is read-only, and that includes running the app or a browser in the checkout: see **Working tree before implement** in `${CLAUDE_PLUGIN_ROOT}/reference/workflow.md`. Every file this skill writes goes in a directory made with `mktemp -d`.

## 1. Read the inputs

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs --issue <n>` in the checkout. Take `config.mockup` (see **Configuration** in `workflow.md`), `issue.spec` and `issue.mockups`, the ids of the mockup rounds already posted, oldest first. With no `issue.mockups`, this is round 1.

When `issue.mockups` already holds 3 rounds, the first round and its two regenerations are spent: generate nothing. Say so, and offer the upload in step 3.

## 2. Decide whether images can be generated

Generate only when all three hold:

- `config.mockup.provider` is not `null`.
- The provider's key is set: `GEMINI_API_KEY` for `google`, `OPENAI_API_KEY` for `openai`. Check with `node -e "process.exit(process.env.<KEY> ? 0 : 1)"`, which never prints the value. Never read a key from a file.
- `gh issue comment --help` lists `--attach` (gh 2.99 or later). It works only with an OAuth login or a classic personal access token, so a cloud session or CI cannot post images.

When one fails, name which one, call no image API, and go to step 3.

## 3. Without generation: ask for an upload

Ask the person to upload a mockup image to the Issue themselves, in a comment of their own, and to say when it is there. Then read the Issue's comments with `gh api repos/{owner}/{repo}/issues/<n>/comments --paginate` and take the image URL from that comment. Take it only from a comment by a trusted login (`trusted` in the trust command's output): any login can post an image. Go to step 6 with that URL.

## 4. Build the prompt

Write one prompt, in English, from:

- The design answers `grilling` settled: the screen's purpose, its users, the mood, and the reference apps the person picked.
- `DESIGN.md` at the root of the default branch, when it exists (`git show origin/<default>:DESIGN.md`): its colours, type, spacing and component rules, so a mockup does not invent a second look.
- For a change to an existing screen, what `ui-placement` read: the host component, its widths, today's layout, and the chosen placement. Say in the prompt that only the placed change is new and the rest of the screen stays as it is. When the person gave a screenshot of today's screen, pass it to the script with `--image` as a reference.
- The screen size: a desktop screen at 16:9.

Write the prompt with the Write tool into a file in a `mktemp -d` directory. Show the person the prompt and, for an existing screen, which reference image goes with it.

On a regeneration, add what the person said about the last round, and say which round this is out of 3.

## 5. Generate and post one round

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/mockup.mjs --provider <provider> --model <model> --prompt <prompt file> --out <a new mktemp -d directory>`, with `--image <file>` for each reference image. It writes `mockup-1.png` to `mockup-3.png` and prints their paths. If it fails, say what failed and offer the upload in step 3; do not retry with another provider.

Write the comment body with the Write tool into the same temporary directory. It starts with the marker on its own line, then the round and the prompt:

```text
<!-- macro-loop:mockup round=<r> -->
**Mockups, round <r> of 3**

Pick one by its number, or ask for another round.

<details><summary>Prompt</summary>

<the prompt>

</details>
```

Post it with `gh issue comment <n> --body-file <body file> --attach <mockup-1.png> --attach <mockup-2.png> --attach <mockup-3.png>`. The command prints the comment's URL; the id after `#issuecomment-` is the comment's id. Read the comment back with `gh api repos/{owner}/{repo}/issues/comments/<id>` and take the three image URLs from its body. It counts as posted only when that read shows the marker and three image URLs; otherwise say it was not posted, with what you saw.

Show the person the comment's link and ask them to pick 1, 2 or 3, or to ask for another round with what to change.

## 6. Record the pick

On a pick, the line for the spec is the picked image's URL:

```text
Mockup: <image URL>
```

- **No spec yet** (`issue.spec` is `null`, as when `grilling` called this skill): give the line back. `spec` writes it right after `Placement:`.
- **A spec exists:** read the spec comment, put the line right after its `Placement:` line, replacing a `Mockup:` line that is already there, and change nothing else. Write the whole body to a file and save it with `gh api -X PATCH repos/{owner}/{repo}/issues/comments/<spec id> -F body=@<file>`. It counts as saved when the PATCH printed the id. If the spec has no `Placement:` line, put it after the `UI: yes` line.

On a request for another round, go back to step 4 while rounds are left. A request after round 3 is refused: say that the two regenerations are spent, and offer the upload in step 3.

When `DESIGN.md` does not exist yet, say that `implement` creates it from the picked mockup in this Issue's PR.
