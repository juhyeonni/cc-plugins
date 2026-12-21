---
name: press
description: Make one HTML report, plan or review in the press design, from this session or a Markdown file. Use ONLY when the user names press (/press, "press로 만들어줘") or a standing rule such as CLAUDE.md says to use press. Never start it for a plain request for a report, summary, document or artifact.
argument-hint: "[file.md] [what it should show]"
---

# Press

You write Markdown; a script turns it into the page. Never write CSS or a whole HTML page here. An interactive page, such as a prototype or an editor, is not for press: say so and make it the usual way.

## 1. Choose the source

- **A Markdown file is given:** copy it to the work folder and keep every sentence as it is, headings included. Only move the title into the frontmatter and put components around what is there, such as a table that compares options. Read `references/format.md` and skip to step 4.
- **No file:** write from this session. Pick the type: a **report** says what was found, a **plan** says what to do, a **review** judges someone's work.

## 2. Ask, or do not

Write at once by default. Ask first only when the user says to, or when this session does not settle what the conclusion is. Then ask at most four questions in one round, each with a recommended answer.

## 3. Write

Read `references/format.md` for the syntax, and the one template that fits: `templates/report.md`, `templates/plan.md` or `templates/review.md`. Do not read the others. Read `references/writing.md` for how to write it.

Then go through the **Check** list at the end of `writing.md` one line at a time against the draft, and fix what fails before you render. This is a step of its own: do it even when the draft reads well.

Instructions or a template file from the user, or from a standing rule, win over all of these: follow their sections and order, and use press only for what they leave open.

Write in the user's language. The page can be Korean, English or Japanese; for any other language, say so and ask which of the three to use.

## 4. Render

1. The folder is what `node ${CLAUDE_PLUGIN_ROOT}/scripts/press-dir.mjs` prints, or the path the user gave. Create it if it is missing. Name the file `YYYY-MM-DD-<slug>.md`, the slug at most four lowercase English words. Never overwrite another document: add `-2`.
2. Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/render.mjs <file>.md`. It writes `<file>.html` beside it.
3. On an error it prints `file:line: reason` and writes nothing. Fix that line in the Markdown and run it again.

Put nothing in the user's repo unless they gave a path there.

## 5. Deliver

- **The user asked for an artifact, a link or to publish:** publish the rendered HTML file as it is with the Artifact tool. Without that tool in this session, say so and open the file instead.
- **Otherwise:** open it in the browser, with `open` on macOS, `xdg-open` on Linux or `start` on Windows. Publish nothing.

Then say, in two or three lines: the conclusion, the path of the HTML file, and one line with what you assumed. Do not repeat the page in the chat.

**To change a page,** edit its Markdown and render again; never edit the HTML. Publish again to the same artifact if it was published.
