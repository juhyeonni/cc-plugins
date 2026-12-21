# Format

```markdown
---
title: The one sentence the page is about
summary: One or two sentences more.
lang: en
---
```

`title` and `lang` (`ko`, `en`, `ja`) are required. Use no `#` heading. Each `##` opens a section and an entry in the contents; `###` and lower do not. What comes before the first `##` is the first screen.

## Components

`:::name[Title]{key="value"}` opens a block and `:::` closes it. A block around another needs more colons: `::::figure` around `:::details`. Colons start at the beginning of the line, never inside a list or a quote. Rows are `- a | b | c`; write `\|` for a real bar. Titles, rows, `note` and `source` take inline Markdown but no HTML; the other attributes are plain text.

First screen: what the reader decides or learns. `label` replaces "Decision needed", for example with "Conclusion" or "Verdict".

```markdown
:::decision[Approve A now and plan B for next quarter.]{label="Decision needed"}
- Now | Move the call out of the transaction. 2 days, low risk.
- You accept | Until then, someone retries stuck orders by hand.
:::
```

At most four key figures: name | value | unit | note. The last two are optional.

```markdown
:::figures
- Outage | 47 | min | 14:02 to 14:49
- Failed orders | 3,214 | | 59% by card
:::
```

Bars: name | number | note. Highlight the one bar the title is about.

```markdown
:::bars[Card orders failed most]{note="Failed orders by payment method" highlight="Card"}
- Card | 1,890 | 59%
- Bank transfer | 364 | 11%
:::
```

One Markdown table that compares options, criteria in the first column. `recommend` is the exact column heading.

```markdown
:::compare[A stops it in two days]{recommend="A. Move the call"}
| | A. Move the call | B. Outbox |
|---|---|---|
| Time | 2 days | 8 days |
:::
```

Timeline: time | what happened | detail. Times are `14:02`, `2026-01-31` or `2026-01-31 14:02`, all of one kind and in order. The space between rows follows the real time. `highlight` is a row's time, and marks the stretch after it. Keep a row to a few words.

```markdown
:::timeline[The wrong lead cost 14 minutes]{note="December 8" highlight="14:23"}
- 14:11 | Alert fires
- 14:23 | Provider suspected | A wrong lead
- 14:37 | Pool found empty
:::
```

A titled frame for anything else: a diagram, a table, a code diff, an image.

````markdown
:::figure[`COMMIT` moved down one line]{note="Order handling" source="PR #12"}
```diff
 insert(order)
-COMMIT
 provider.charge(order)
+COMMIT
```
:::
````

Raw material the conclusion does not need:

```markdown
:::details[How the limit was calculated]
Pool size divided by hold time.
:::
```

`figure`, `bars`, `compare` and `timeline` all take `note` (scope, unit, period) and `source`.

## In the text

- **Margin note:** `[^pool]` in the text, and `[^pool]: One or two sentences.` on a line of its own.
- **Estimate:** `:estimate[about 24 a second]` marks what was not verified. Give the reason in a note.
- **Pairs without a heading row:** a table whose heading cells are empty, for things such as "What worked" and "What did not".

## Your own drawing

When no component fits, write `<svg>` or HTML at the start of a line. Inside it, use the theme's colors so that dark mode works: `var(--ink)`, `var(--dim)` for secondary, `var(--line)`, `var(--panel)`, `var(--bar)`, and `var(--accent)` for the one thing that matters.

- Give the SVG a `viewBox` at most 440 wide when it can be, with text of 13 or more, so a phone shows it whole. A wider one scrolls sideways there.
- What is inside HTML is HTML only: no Markdown, notes or `:estimate` there. Close every element, and start one that holds a blank line on its own line.
- Give an `id` inside an SVG a name that no other drawing on the page uses.
- Set `role="img"` and an `aria-label` that says what the drawing shows.
- Leave room for text: a Korean or Japanese character is as wide as the font size.
