# Press

**Turn a session's result into one HTML page that reads fast and always looks the same.**

## Why

Ask Claude for a report as an HTML artifact and it writes all the CSS and markup again, every time. That is slow, costs output tokens, and no two pages look alike.

With press, Claude writes Markdown with a few components, and a script renders the page. In a comparison of one incident report, three runs each way:

| | Full HTML | Markdown + press prototype |
|---|---|---|
| Generation time | 111 s | 43 s |
| Output tokens | 15,038 | 5,733 |
| Cost | $0.47 | $0.20 |

These are averages from the prototype, on one kind of document. Other documents and later edits were not measured.

## Use

```
/press                                  a page from this session
/press notes.md                         the same sentences, in the press design
/press as a plan, ask me first          questions before writing
/press and publish it                   an artifact on claude.ai
/press following docs/report-format.md  your own format instead of the template
```

press runs only when you name it. To have it used without asking each time, say so in your `CLAUDE.md`, for example: "Make reports with press."

Without a word about publishing, the page opens in your browser and stays on your machine.

## What you get

- **Three types.** A report says what was found, a plan says what to do, a review judges someone's work. Each has a template that says which sections it needs.
- **The conclusion first.** The first screen is enough to decide on. The body holds the evidence, and collapsed sections hold raw material.
- **Built like a paper, said in plain words.** Each finding goes claim, evidence, meaning, and the draft is checked against a list of writing principles before it becomes a page.
- **Common pictures ready made.** Key figures, bars, trend lines, timelines, flows, sequences, trees, comparisons and check lists are a few rows of text each, so nothing has to be drawn by hand.
- **Marked estimates.** A claim that was not checked says so, with the reason in the margin.
- **One design.** Contents on the left, notes in the right margin, light and dark, and one column on a phone. Korean, English and Japanese.

Interactive pages, such as prototypes and editors, are not for press.

## Files

The Markdown and the HTML go in a folder per project under `~/.claude/press/` (or `$CLAUDE_CONFIG_DIR/press/`), or where you say. To change a page, edit the Markdown and render it again:

```bash
node plugins/press/scripts/render.mjs page.md
```

A mistake in the syntax stops with the file, the line and the reason. The syntax is in [`format.md`](skills/press/references/format.md).

| Path | What |
|---|---|
| `skills/press/SKILL.md` | When it runs, what it asks, how it delivers |
| `skills/press/templates/` | The sections of a report, a plan and a review |
| `skills/press/references/` | The syntax, and how to write for a reader who decides |
| `scripts/render.mjs` | Markdown to one HTML file |
| `theme/` | The design: colors are CSS variables at the top of `theme.css` |
| `vendor/marked/` | [marked](https://github.com/markedjs/marked) 18.4.2 (MIT), unchanged, so nothing has to be installed |

Raw HTML in the Markdown reaches the page as it is. Do not render a file you do not trust.

The page loads its fonts from Google Fonts; without a connection it falls back to the system's.

## Install

Add the marketplace first (see the [repo README](../../README.md)), then:

```
/plugin install press@juhyeonni
```

Restart Claude Code after installing. It needs Node.js 20 or later.
