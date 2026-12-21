import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const plugin = fileURLToPath(new URL('../../plugins/press', import.meta.url))
const base = mkdtempSync(join(tmpdir(), 'press-'))
cpSync(plugin, join(base, 'plugin'), { recursive: true })

let count = 0
const run = (markdown) => {
  const input = join(base, `${++count}.md`)
  const output = join(base, `${count}.html`)
  writeFileSync(input, markdown)
  const { status, stderr } = spawnSync(process.execPath, [join(base, 'plugin/scripts/render.mjs'), input, output], { encoding: 'utf8' })
  return { status, stderr, html: existsSync(output) ? readFileSync(output, 'utf8') : null }
}
const doc = (body, lang = 'en') => `---\ntitle: T\nlang: ${lang}\n---\n${body}\n`
const page = (body, lang) => {
  const { status, stderr, html } = run(doc(body, lang))
  assert.equal(status, 0, stderr)
  return html
}
const main = (html) => html.match(/<body>([\s\S]*?)<script>/)[1]
const text = (html) => main(html).replace(/<[^>]+>/g, '')

const everything = `:::decision[Approve A now]{label="Decision"}
- Now | Move the call. 2 days
:::

:::figures
- Outage | 47 | min | 14:02 to 14:49
- Failed | 3,214 | orders
:::

## The pool ran dry

The pool ran out.[^pool] About :estimate[24 per second] remained.

::::figure[Where it stuck]{note="v2.31" source="logs"}
<svg viewBox="0 0 600 80">

<text x="0" y="20">a_b_c</text>

</svg>

:::details[How]
Pool size divided by *hold* time.
:::
::::

:::bars[Card failed most]{note="orders" highlight="Card"}
- Card | 1890 | 59%
- Bank | 364
:::

\`\`\`diff
 BEGIN
-COMMIT late
+COMMIT early
\`\`\`

## Two options

:::compare[A is faster]{recommend="A"}
| | A | B |
|---|---|---|
| Time | 2 days | 8 days |
:::

:::timeline[Ten minutes lost]{highlight="14:06"}
- 14:02 | Deploy
- 14:06 | Wrong lead | Blamed the provider
- 14:16 | Found
:::

:::line[Trend]{series="Card | Bank" highlight="b"}
- a | 210 | 180
- b | 840 | 190
- c | 1,230 | 185
:::

:::flow[Steps]{highlight="API"}
- Client | web | order
- API
:::

:::sequence[Calls]{highlight="BEGIN"}
- API | DB | BEGIN
- DB | API | ok | reply
- DB | DB | flush
:::

:::tree[Files]{highlight="b"}
- a
  - b | note
:::

:::checks[Criteria]
- pass | One
- fail | Two | why
- unknown | Three
:::

:::callout[Wait]
Not *yet*.
:::

[^pool]: Connections kept open for reuse.`

test('the plugin folder alone renders one file that only calls Google Fonts', () => {
  const html = page(everything)
  const urls = [...html.matchAll(/(?:src|href)="([^"#][^"]*)"|url\(([^)]+)\)|@import\s+["']([^"']+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
  assert.ok(urls.length > 0)
  for (const url of urls) assert.match(url, /^https:\/\/fonts\.(googleapis|gstatic)\.com/)
  assert.doesNotMatch(html, /\bfetch\(|XMLHttpRequest|\bimport\(/)
})

test('every component renders and leaves no source syntax behind', () => {
  const html = page(everything)
  for (const name of ['decision', 'figures', 'bars', 'compare', 'timeline', 'line', 'flow', 'sequence', 'tree', 'checks', 'callout', 'diff', 'note', 'est']) {
    assert.match(main(html), new RegExp(`class="${name}[" ]`), name)
  }
  assert.match(html, /<figure>[\s\S]*<details>[\s\S]*<\/details>[\s\S]*<\/figure>/)
  assert.match(html, /<th class="pick" scope="col">/)
  assert.doesNotMatch(text(html), /:::|\[\^|:estimate/)
})

test('a note comes right after its paragraph and links both ways', () => {
  assert.match(page(everything), /href="#press-note-1" id="press-ref-1"[\s\S]*?<\/p>\s*<aside class="note" id="press-note-1"><a href="#press-ref-1"/)
})

test('bad syntax fails with its line number and writes nothing', () => {
  const cases = {
    'unknown component': [':::nope\nx\n:::', 6, /nope/],
    'unclosed block': ['ok\n\n:::details[A]\nx', 8, /never closed/],
    'unclosed inner block': ['::::figure[A]\n\n:::details[B]\nx\n::::\n\n:::details[C]\ny', 12, /never closed/],
    'malformed attribute': [':::bars[A]{note=orders}\n- a | 1\n:::', 6, /attribute/],
    'unknown attribute': [':::bars[A]{colour="red"}\n- a | 1\n:::', 6, /colour/],
    'unclosed title': [':::details[A\nx\n:::', 6, /title/],
    'footnote without a definition': ['ok\n\nText.[^x]', 8, /\[\^x\]/],
    'footnote nobody cites': ['ok\n\n[^x]: Lost.', 8, /\[\^x\]/],
    'nested block with as many colons': [':::figure[A]\n:::details[B]\nx\n:::\n:::', 7, /fewer/],
    'closing nothing': ['ok\n:::', 7, /closes nothing/],
    'row that is not a row': [':::bars[A]\n- a | 1\noops\n:::', 8, /oops/],
    'bar without a number': [':::bars[A]\n- a | many\n:::', 7, /number/],
    'highlight that matches nothing': [':::bars[A]{highlight="z"}\n- a | 1\n:::', 6, /highlight/],
    'time out of order': [':::timeline[A]\n- 14:06 | b\n- 14:02 | a\n:::', 8, /order/],
    'time that does not exist': [':::timeline[A]\n- 14:06 | b\n- 25:00 | a\n:::', 8, /25:00/],
    'date that does not exist': [':::timeline[A]\n- 2026-02-01 | b\n- 2026-02-31 | a\n:::', 8, /2026-02-31/],
    'line without a number': [':::line[A]\n- a | 1\n- b | x\n:::', 8, /numbers/],
    'line with an uneven row': [':::line[A]{series="p | q"}\n- a | 1 | 2\n- b | 1\n:::', 8, /1 values/],
    'line without series names': [':::line[A]\n- a | 1 | 2\n- b | 1 | 2\n:::', 6, /series/],
    'line with one point': [':::line[A]\n- a | 1\n:::', 6, /2 points/],
    'line out of order': [':::line[A]\n- 2026-01-02 | 1\n- 2026-01-01 | 2\n:::', 8, /order/],
    'flow that leads nowhere': [':::flow[A]\n- a\n- b | c | d\n:::', 8, /nowhere/],
    'sequence with one participant': [':::sequence[A]\n- a | a | x\n:::', 6, /participants/],
    'sequence without a message': [':::sequence[A]\n- a | b | \n:::', 7, /message/],
    'sequence with an unknown kind': [':::sequence[A]\n- a | b | x | answer\n:::', 7, /reply/],
    'sequence that replies to itself': [':::sequence[A]\n- a | b | x\n- b | b | y | reply\n:::', 8, /reply/],
    'tree that skips a level': [':::tree[A]\n- a\n    - b\n:::', 8, /level/],
    'tree with an odd indent': [':::tree[A]\n- a\n - b\n:::', 8, /two spaces/],
    'check of an unknown state': [':::checks[A]\n- ok | a\n:::', 7, /pass, fail, unknown/],
    'empty callout': [':::callout[A]\n:::', 6, /no text/],
    'section heading in a block': [':::details[A]\nx\n\n## B\n:::', 9, /##/],
    'unclosed svg': ['ok\n\n<svg>\n<text>', 8, /svg/],
    'unclosed estimate': ['About :estimate[24 a second.', 6, /estimate/],
    'indented component': ['ok\n\n :::nope\nx\n :::', 8, /beginning of the line/],
    'component in a list': ['- a\n\n  :::details[A]\n  x\n  :::', 8, /beginning of the line/],
    'component after a list marker': ['- :::details[A]', 6, /beginning of the line/],
    'component in a quote': ['> :::details[A]', 6, /beginning of the line/],
    'indented closing': [':::details[A]\nx\n  :::', 8, /beginning of the line/],
    'section heading in a quote': ['ok\n\n> ## A', 8, /##/],
    'note cited only in raw HTML': ['<div>a[^x]</div>\n\n[^x]: Lost.', 8, /raw HTML/],
    'unclosed element': ['ok\n\n<aside>\n\nText.', 8, /<aside> is never closed/],
    'HTML with a blank line, begun inside a line': ['ok\n\nSee <span>a\n\n  b</span>', 8, /own line/],
    'HTML with a blank line, begun after a list marker': ['- <aside>\n\n      <p>a</p>\n  </aside>', 6, /own line/],
    'bar in HTML in a table cell': ['| a | b |\n|---|---|\n| c | d |\n| <i>x | y</i> | e |', 9, /cell/],
    'title as a heading': ['# Again', 6, /title/],
  }
  for (const [name, [body, line, message]] of Object.entries(cases)) {
    const { status, stderr, html } = run(`---\ntitle: T\nlang: en\n---\n\n${body}\n`)
    assert.notEqual(status, 0, name)
    assert.match(stderr, new RegExp(`:${line}: `), `${name}: ${stderr}`)
    assert.match(stderr, message, name)
    assert.equal(html, null, name)
  }
})

test('source syntax inside code is left alone', () => {
  const html = page('Use `:::bars` and `[^1]`.\n\n```md\n:::bars[A]\n[^1]: x\n## no\n:::\n```')
  assert.match(text(html), /:::bars and \[\^1\]/)
  assert.match(text(html), /\[\^1\]: x/)
})

test('inline SVG and HTML pass through unchanged', () => {
  const svg = '<svg viewBox="0 0 10 10">\n\n<text>*a* & _b_ :::</text>\n\n</svg>'
  const div = '<div class="own">\n<div>1</div>\n\n* not a list\n</div>'
  const html = page(`${svg}\n\n${div}\n\nA <kbd>K</kbd> key.`)
  assert.ok(html.includes(svg))
  assert.ok(html.includes(div))
  assert.ok(html.includes('A <kbd>K</kbd> key.'))
})

test('titles, labels and code are escaped', () => {
  const { html } = run(`---\ntitle: List<T> & co\nlang: en\n---\n## Map<K> & more

:::bars[Set<V> & so on]{note="x < y"}
- Row<i> & a | 1
:::

\`\`\`js
a < b && c
\`\`\``)
  for (const escaped of ['List&lt;T&gt; &amp; co', 'Map&lt;K&gt; &amp; more', 'Set&lt;V&gt; &amp; so on', 'x &lt; y', 'Row&lt;i&gt; &amp; a', 'a &lt; b &amp;&amp; c']) {
    assert.ok(html.includes(escaped), escaped)
  }
  assert.doesNotMatch(main(html), /<(T|K|V)>/)
})

const heights = (html) => [...html.matchAll(/--gap:([\d.]+)px/g)].map((m) => Number(m[1]))

test('timeline gaps follow the elapsed time', () => {
  const [first, second, third] = heights(page(':::timeline[A]\n- 14:02 | a\n- 14:06 | b\n- 14:16 | c\n- 14:18 | d\n:::'))
  assert.ok(Math.abs(second / first - 2.5) < 0.01)
  assert.ok(Math.abs(first / third - 2) < 0.01)
})

test('a shortened timeline gap says how long it really is', () => {
  const body = ':::timeline[A]\n- 2026-01-01 | a\n- 2026-01-03 | b\n- 2026-02-21 | c\n- 2026-02-25 | d\n:::'
  const html = page(body)
  const [first, second, third] = heights(html)
  assert.ok(second < first * 24.5)
  assert.ok(Math.abs(third / first - 2) < 0.01)
  assert.match(text(html), /7 weeks/)
  assert.doesNotMatch(text(html), /2 days|4 days/)
  assert.match(text(page(body, 'ko')), /7주/)
})

test('the contents list every section heading in order and link to it', () => {
  const html = page('## One & only\n\n### Sub\n\n## Two[^a]\n\nText.\n\n## One & only\n\n[^a]: Note.')
  const nav = html.match(/<nav[\s\S]*?<\/nav>/)[0]
  const links = [...nav.matchAll(/<a href="#([^"]+)">(.*?)<\/a>/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(links.map((l) => l[1]), ['One &amp; only', 'Two', 'One &amp; only'])
  assert.equal(new Set(links.map((l) => l[0])).size, 3)
  for (const [id] of links) assert.ok(html.includes(`<h2 id="${id}">`), id)
})

test('each language sets its page language, fonts and labels', () => {
  const body = `## A\n\nAbout :estimate[24].`
  const seen = { ko: ['Noto Serif KR', '추정'], en: ['Source Serif 4', 'Estimate'], ja: ['Noto Serif JP', '推定'] }
  for (const [lang, [font, label]] of Object.entries(seen)) {
    const html = page(body, lang)
    assert.match(html, new RegExp(`<html lang="${lang}"`))
    assert.ok(html.includes(`"${font}"`) && html.includes(font.replaceAll(' ', '+')), font)
    assert.ok(text(html).includes(label), label)
    for (const [other, [otherFont]] of Object.entries(seen)) if (other !== lang) assert.ok(!html.includes(otherFont), otherFont)
  }
})

test('the frontmatter needs a title and a known language', () => {
  for (const [front, line, message] of [['title: T\nlang: fr', 3, /fr/], ['title: T', 1, /lang/], ['lang: en', 1, /title/], ['title: T\nlang: en\nsumary: x', 4, /sumary/]]) {
    const { status, stderr, html } = run(`---\n${front}\n---\nText.\n`)
    assert.notEqual(status, 0)
    assert.match(stderr, new RegExp(`:${line}: `), stderr)
    assert.match(stderr, message)
    assert.equal(html, null)
  }
})

test('reference links work across blocks', () => {
  assert.match(page('See [docs][d].\n\n:::details[A]\nAnd [docs][d].\n:::\n\n[d]: https://example.com'), /example\.com[\s\S]*<details>[\s\S]*example\.com/)
})

test('every example in the format guide renders', () => {
  const guide = readFileSync(join(plugin, 'skills/press/references/format.md'), 'utf8')
  const examples = [...guide.matchAll(/^(`{3,4})markdown\n([\s\S]*?)^\1$/gm)].map((m) => m[2]).filter((example) => example.startsWith(':::'))
  assert.equal(examples.length, 13)
  for (const example of examples) assert.doesNotMatch(text(page(example)), /:::/)
})

test('bold ends at its asterisks when a particle follows punctuation', () => {
  const html = page('**B안(아웃박스)**은 다음 분기에, **"지금"**은 A안. 3 ** 2 ** 1.', 'ko')
  assert.ok(html.includes('<strong>B안(아웃박스)</strong>은'))
  assert.match(html, /<strong>&quot;지금&quot;<\/strong>은/)
  assert.ok(html.includes('3 ** 2 ** 1'))
})

test('notes in the title and summary work, and a missing one names its line', () => {
  const { html } = run('---\ntitle: Outage[^a]\nsummary: Short[^b]\nlang: en\n---\nText[^c]\n\n[^a]: One.\n[^b]: Two.\n [^c]: Three.')
  assert.match(html, /<title>Outage<\/title>/)
  assert.match(html.match(/<header>[\s\S]*?<\/header>/)[0], /id="press-note-1"[\s\S]*One\.[\s\S]*id="press-note-2"[\s\S]*Two\./)
  assert.match(main(html), /id="press-note-3"[\s\S]*Three\./)

  const missing = run('---\ntitle: T\nsummary: Short[^b]\nlang: en\n---\nText.')
  assert.match(missing.stderr, /:3: .*\[\^b\]/)
  assert.equal(missing.html, null)
})

test('an indented SVG with a blank line stays unchanged, and indented code may hold colons', () => {
  const svg = '  <svg viewBox="0 0 10 10">\n\n    <text>*a*</text>\n\n  </svg>'
  assert.ok(page(svg).includes(svg))
  assert.match(text(page('- a\n\n    ```md\n    :::bars\n    ```')), /:::bars/)
})

test('HTML of any kind passes through unchanged, wherever it stands', () => {
  const blocks = [
    '<aside class="x">\n\n    <p>hi *a*</p>\n</aside>',
    '<ul>\n<li>1</li>\n\n    <li>_2_</li>\n</ul>',
    '<my-card title="a > b">\n\n# not a heading\n\n</my-card>',
    '<p>one *a*</p>',
    '<!-- a\n\n:::nope\n-->',
    '<span>\n\n*a*\n\n</span>',
    '<div>\n<div>\n\n    x\n</div>\n</div>',
  ]
  for (const html of blocks) assert.ok(page(`Before.\n\n${html}\n\nAfter.`).includes(html), html)
  const inline = ['<svg viewBox="0 0 9 9"><text>*a* _b_ `c`</text></svg>', '<b title="x > y">*a*</b>', '<i><i>_a_</i> &amp; [x](y)</i>', '<img src="a_b_c.png" alt="*">', '<br>']
  for (const html of inline) {
    for (const place of ['See HTML here.', '- item HTML end', '| a |\n|---|\n| HTML |', '> quote HTML', '**bold** HTML *em*']) {
      assert.ok(page(place.replace('HTML', () => html)).includes(html), `${html} in ${place}`)
    }
  }
})

test('HTML in code and generics in code stay text', () => {
  const html = page('Use `<aside>` and `List<T>`.\n\n    <aside>\n\n```html\n<ul>\n```\n\n<https://example.com> and 1 < 2')
  assert.match(html, /<code>&lt;aside&gt;<\/code>/)
  assert.match(html, /<code>&lt;ul&gt;<\/code>/)
  assert.match(html, /<a href="https:\/\/example\.com">/)
})

test('no heading shares its id with anything else on the page', () => {
  const html = page('## A\n\n## A\n\n## A 1\n\n## TOC\n\n## press-contents\n\n## Press ref 1\n\n## Own\n\nText[^a]\n\n<svg viewBox="0 0 9 9"><g id="own"/></svg>\n\n[^a]: Note.')
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length, ids.join(' '))
  const links = [...html.match(/<nav[\s\S]*?<\/nav>/)[0].matchAll(/href="#([^"]+)">(.*?)</g)]
  assert.equal(links.length, 7)
  for (const [, id, label] of links) assert.ok(html.includes(`<h2 id="${id}">${label}<`), `${id} ${label}`)
})

const xsOf = (html) => [...html.match(/<polyline points="([^"]+)"/)[1].matchAll(/([\d.]+),([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])

test('a line spaces times by the time between them, and other values evenly', () => {
  const dated = xsOf(page(':::line[A]\n- 2026-01-01 | 0\n- 2026-01-02 | 5\n- 2026-01-11 | 10\n:::'))
  assert.deepEqual(dated, [[0, 200], [10, 100], [100, 0]])
  assert.deepEqual(xsOf(page(':::line[A]\n- Q1 | 0\n- Q2 | 5\n- Q3 | 10\n:::')).map((p) => p[0]), [0, 50, 100])
})

test('a line keeps every value inside the plot, on round ticks', () => {
  for (const values of [[0, 0], [5, 5], [-3, 4], [-8, -2], [0.001, 0.0032], [99.91, 99.97], [1234567, 2]]) {
    const html = page(`:::line[A]\n${values.map((v, i) => `- p${i} | ${v}`).join('\n')}\n:::`)
    for (const [, y] of xsOf(html)) assert.ok(y >= 0 && y <= 200, `${values}: ${y}`)
    const ticks = [...html.match(/class="ticks">(.*?)<\/div>/)[1].matchAll(/>([^<]+)</g)].map((m) => m[1])
    assert.ok(ticks.length >= 2 && ticks.length <= 7 && ticks.every((t) => t.length <= 9), `${values}: ${ticks}`)
  }
})

test('check states are written in the language of the page', () => {
  const body = ':::checks[A]\n- pass | a\n- fail | b\n- unknown | c\n:::'
  assert.match(text(page(body, 'ko')), /통과[\s\S]*실패[\s\S]*확인 못 함/)
  assert.match(text(page(body, 'ja')), /合格[\s\S]*不合格[\s\S]*未確認/)
})

test('a line says when its axis does not start at zero', () => {
  const chart = (a, b) => page(`:::line[A]\n- a | ${a}\n- b | ${b}\n:::`)
  assert.match(text(chart(95, 100)), /axis starts at 94/)
  for (const [a, b] of [[0, 100], [40, 100], [-5, 5]]) assert.doesNotMatch(text(chart(a, b)), /axis starts/)
})

test('a line writes the year or the day its dates share once', () => {
  const labels = (rows) => [...page(`:::line[A]\n${rows.map((x, i) => `- ${x} | ${i}`).join('\n')}\n:::`).match(/<div class="xs">.*?<\/figure>/s)[0].matchAll(/>([^<\n]+)</g)].map((m) => m[1])
  assert.deepEqual(labels(['2026-12-01', '2026-12-09']), ['12-01', '12-09', '2026'])
  assert.deepEqual(labels(['2026-12-08 14:02', '2026-12-08 15:00']), ['14:02', '15:00', '2026-12-08'])
  assert.deepEqual(labels(['2026-12-01', '2027-01-09']), ['2026-12-01', '2027-01-09'])
  assert.deepEqual(labels(['14:02', '15:00']), ['14:02', '15:00'])
})

test('a column of numbers aligns right by itself, and nothing else does', () => {
  const html = page('| Name | Count | Share | Date | Left |\n|---|---|---|---|:--|\n| 1 | 1,200 | 4.5% | 2026-01-02 | 7 |\n| 2 | - | 12% | 2026-01-03 | 8 |')
  const heads = [...html.matchAll(/<th([^>]*) scope="col">(\w+)/g)].map((m) => [m[2], /num/.test(m[1])])
  assert.deepEqual(heads, [['Name', false], ['Count', true], ['Share', true], ['Date', false], ['Left', false]])
})
