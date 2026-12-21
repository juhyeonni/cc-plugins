import { readFileSync, writeFileSync } from 'node:fs'
import { Marked } from '../vendor/marked/marked.esm.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const GOOGLE = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&'
const LANGS = {
  ko: {
    sans: 'Noto Sans KR', serif: 'Noto Serif KR', sansFallback: '"Apple SD Gothic Neo","Malgun Gothic",sans-serif', serifFallback: 'AppleMyungjo,Batang,serif',
    contents: '목차', estimate: '추정', recommended: '추천', decision: '결정이 필요합니다', source: '출처', copy: '복사', copied: '복사됨', copyFailed: '복사하지 못함', note: '주석', back: '본문으로', link: '이 제목의 링크', pass: '통과', fail: '실패', unknown: '확인 못 함', caution: '주의', axis: (from) => `세로축은 ${from}부터 시작합니다`,
  },
  en: {
    sans: 'Source Sans 3', serif: 'Source Serif 4', sansFallback: 'system-ui,sans-serif', serifFallback: 'Georgia,serif',
    contents: 'Contents', estimate: 'Estimate', recommended: 'Recommended', decision: 'Decision needed', source: 'Source', copy: 'Copy', copied: 'Copied', copyFailed: 'Copy failed', note: 'Note', back: 'Back to text', link: 'Link to this heading', pass: 'Pass', fail: 'Fail', unknown: 'Not checked', caution: 'Caution', axis: (from) => `The vertical axis starts at ${from}`,
  },
  ja: {
    sans: 'Noto Sans JP', serif: 'Noto Serif JP', sansFallback: '"Hiragino Sans","Yu Gothic",sans-serif', serifFallback: '"Hiragino Mincho ProN","Yu Mincho",serif',
    contents: '目次', estimate: '推定', recommended: '推奨', decision: '判断が必要です', source: '出典', copy: 'コピー', copied: 'コピーしました', copyFailed: 'コピーできません', note: '注', back: '本文へ', link: 'この見出しへのリンク', pass: '合格', fail: '不合格', unknown: '未確認', caution: '注意', axis: (from) => `縦軸は${from}から始まります`,
  },
}

class SourceError extends Error {
  constructor(line, message) {
    super(message)
    this.line = line
  }
}
const fail = (line, message) => {
  throw new SourceError(line, message)
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isFence = (line) => /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
const closesFence = (line, fence) => {
  const mark = isFence(line)
  return mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark
}

// calls visit(line, index, inCode) for each line, tracking fenced code
function eachLine(lines, visit) {
  let fence = null
  lines.forEach((line, i) => {
    if (fence) {
      visit(line, i, true)
      if (closesFence(line, fence)) fence = null
      return
    }
    fence = isFence(line) ?? null
    visit(line, i, fence !== null)
  })
}

function render(source) {
  const all = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const { meta, lineOf, start } = frontmatter(all)
  const words = LANGS[meta.lang]
  const lines = all.slice(start)
  const front = ['title', 'summary'].filter((key) => meta[key]).map((key) => [meta[key], lineOf[key]])
  const notes = takeNotes(lines, start + 1, front)
  checkHtml(lines, start + 1)
  const links = []
  eachLine(lines, (line, _, inCode) => {
    if (!inCode && /^ {0,3}\[[^\]^][^\]]*\]:\s*\S/.test(line)) links.push(line)
  })

  let pending = []
  let cited = 0
  let insideNote = null
  const cite = (id) => {
    const note = notes.get(id)
    if (insideNote) fail(insideNote.line, `a note cannot cite another note: [^${id}]`)
    const first = !note.number
    if (first) {
      note.number = ++cited
      pending.push(note)
    }
    const n = note.number
    return `<a class="ref" href="#press-note-${n}"${first ? ` id="press-ref-${n}"` : ''} aria-label="${words.note} ${n}">${n}</a>`
  }
  const flushNotes = () => {
    const out = pending.map((note) => {
      insideNote = note
      const html = body.parseInline(note.text)
      insideNote = null
      return `<aside class="note" id="press-note-${note.number}"><a href="#press-ref-${note.number}" aria-label="${words.back}">${note.number}</a>${html}</aside>`
    })
    pending = []
    return out.join('\n')
  }

  const extensions = [
    // CommonMark leaves **괄호(이런)**은 as it is: it wants a space after the punctuation
    {
      name: 'strong', level: 'inline',
      start: (s) => s.indexOf('**'),
      tokenizer(s) {
        const m = /^\*\*(?![\s*])([^*]*[^\s*])\*\*(?!\*)/.exec(s)
        return m ? { type: 'strong', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) } : undefined
      },
    },
    {
      name: 'cite', level: 'inline',
      start: (s) => s.indexOf('[^'),
      tokenizer(s) {
        const m = /^\[\^([^\]\s]+)\]/.exec(s)
        return m ? { type: 'cite', raw: m[0], id: m[1] } : undefined
      },
      renderer: (token) => cite(token.id),
    },
    {
      name: 'estimate', level: 'inline',
      start: (s) => s.indexOf(':estimate['),
      tokenizer(s) {
        const m = /^:estimate\[((?:[^[\]]|\[[^\]]*\])+)\]/.exec(s)
        return m ? { type: 'estimate', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined
      },
      renderer(token) {
        return `<span class="est">${this.parser.parseInline(token.tokens)}<small>${words.estimate}</small></span>`
      },
    },
  ]
  // an element inside a line, up to its closing tag, is HTML and nothing else
  const element = {
    name: 'element', level: 'inline',
    start: (s) => s.search(/<[a-z]/i),
    tokenizer(s) {
      const end = VOID.has(tagOf(s)) ? -1 : elementEnd(s)
      return end > 0 ? { type: 'element', raw: s.slice(0, end) } : undefined
    },
    renderer: (token) => token.raw,
  }
  const renderer = {
    code: ({ text, lang }) => codeBlock(text, lang, words),
    table(token) {
      return table(token, (cell) => this.parser.parseInline(cell.tokens))
    },
  }
  const body = new Marked({ extensions: [...extensions, element], renderer })
  const label = new Marked({ extensions, renderer: { html: ({ text }) => esc(text) } })
  const inline = (s) => label.parseInline(s)

  const ids = takenIds(lines, notes.size)
  const headingId = (text) => {
    const slug = text.toLowerCase().replace(/<[^>]*>|&\w+;/g, '').replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'section'
    let id = slug
    for (let n = 1; ids.has(id); n++) id = `${slug}-${n}`
    ids.add(id)
    return id
  }

  const caption = (title, { note }) =>
    title || note ? `<figcaption>${title ? `<strong>${inline(title)}</strong>` : ''}${note ? `<span>${inline(note)}</span>` : ''}</figcaption>` : ''
  const figure = (block, html) => {
    const head = caption(block.title, block.attrs)
    const content = html()
    const { source: from } = block.attrs
    return `<figure>${head}${content}${from ? `<p class="src">${words.source}: ${inline(from)}</p>` : ''}</figure>`
  }

  const components = {
    decision: {
      attrs: ['label'],
      html(block) {
        const rows = cells(block, 2, 2)
        const head = `<p class="ask">${esc(block.attrs.label ?? words.decision)}</p>${block.title ? `<p class="answer">${inline(block.title)}</p>` : ''}`
        return `<div class="decision">${head}${rows.length ? `<dl>${rows.map(({ row: [term, text] }) => `<div><dt>${inline(term)}</dt><dd>${inline(text)}</dd></div>`).join('')}</dl>` : ''}</div>`
      },
    },
    figures: {
      attrs: [],
      html(block) {
        const rows = cells(block, 2, 4)
        if (rows.length > 4) fail(rows[4].line, 'figures takes at most 4 rows: keep the numbers the conclusion needs')
        return `<dl class="figures" style="--n:${rows.length}">${rows.map(({ row: [name, value, unit, note] }) => `<div><dt>${inline(name)}</dt><dd>${inline(value)}${unit ? `<span>${inline(unit)}</span>` : ''}${note ? `<small>${inline(note)}</small>` : ''}</dd></div>`).join('')}</dl>`
      },
    },
    figure: {
      attrs: ['note', 'source'],
      html: (block) => figure(block, () => blocks(block.lines, block.line + 1)),
    },
    bars: {
      attrs: ['note', 'source', 'highlight'],
      html(block) {
        const rows = cells(block, 2, 3).map(({ row: [name, value, note], line }) => {
          const number = toNumber(value)
          if (!(number >= 0)) fail(line, `a bar needs a number of zero or more, not "${value}"`)
          return { name, value, number, note }
        })
        const highlight = highlighted(block, rows.map((r) => r.name))
        const max = Math.max(...rows.map((r) => r.number)) || 1
        return figure(block, () => `<div class="bars">${rows.map((r) => `<span${r.name === highlight ? ' class="on"' : ''}>${inline(r.name)}</span><div><i${r.name === highlight ? ' class="on"' : ''} style="--r:${(r.number / max).toFixed(4)}"></i><b>${esc(r.value)}</b>${r.note ? `<small>${inline(r.note)}</small>` : ''}</div>`).join('')}</div>`)
      },
    },
    compare: {
      attrs: ['note', 'source', 'recommend'],
      html(block) {
        const tokens = lex(block.lines).filter((t) => t.type !== 'space')
        if (tokens.length !== 1 || tokens[0].type !== 'table') fail(block.line, 'compare needs one Markdown table and nothing else')
        const { recommend } = block.attrs
        const pick = recommend === undefined ? -1 : tokens[0].header.findIndex((cell) => cell.text === recommend)
        if (recommend !== undefined && pick === -1) fail(block.line, `recommend "${recommend}" matches no column heading`)
        return figure(block, () => table(tokens[0], (cell) => body.Parser.parseInline(cell.tokens, body.defaults), { pick, recommended: words.recommended, className: 'compare' }))
      },
    },
    timeline: {
      attrs: ['note', 'source', 'highlight'],
      html: (block) => figure(block, () => timeline(block, cells(block, 2, 3), inline, meta.lang)),
    },
    line: {
      attrs: ['note', 'source', 'highlight', 'series'],
      html: (block) => figure(block, () => lineChart(block, cells(block, 2, 4), inline, words.axis)),
    },
    flow: {
      attrs: ['note', 'source', 'highlight'],
      html: (block) => figure(block, () => flow(block, cells(block, 1, 3), inline)),
    },
    sequence: {
      attrs: ['note', 'source', 'highlight'],
      html: (block) => figure(block, () => sequence(block, cells(block, 3, 4), inline)),
    },
    tree: {
      attrs: ['note', 'source', 'highlight'],
      html: (block) => figure(block, () => tree(block, inline)),
    },
    checks: {
      attrs: ['note', 'source'],
      html(block) {
        const rows = cells(block, 2, 3)
        for (const { row: [state], line } of rows) if (!Object.hasOwn(CHECKS, state)) fail(line, `a check is ${Object.keys(CHECKS).join(', ')}, not "${state}"`)
        return figure(block, () => `<ul class="checks">${rows.map(({ row: [state, text, detail] }) => `<li class="${state}"><b><i aria-hidden="true">${CHECKS[state]}</i>${words[state]}</b><div>${inline(text)}${detail ? `<small>${inline(detail)}</small>` : ''}</div></li>`).join('')}</ul>`)
      },
    },
    callout: {
      attrs: ['label'],
      html(block) {
        if (!block.lines.some((line) => line.trim())) fail(block.line, 'callout has no text')
        return `<div class="callout" role="note"><p class="ask">${esc(block.attrs.label ?? words.caution)}</p>${block.title ? `<p class="point">${inline(block.title)}</p>` : ''}${blocks(block.lines, block.line + 1)}</div>`
      },
    },
    details: {
      attrs: [],
      html(block) {
        if (!block.title) fail(block.line, 'details needs a title: :::details[Title]')
        return `<details><summary>${inline(block.title)}</summary><div>${blocks(block.lines, block.line + 1)}</div></details>`
      },
    },
  }

  const lex = (chunk) => body.lexer(`${chunk.join('\n')}\n\n${links.join('\n')}`)

  const component = (block) => {
    if (!Object.hasOwn(components, block.name)) fail(block.line, `unknown component "${block.name}" (use ${Object.keys(components).join(', ')})`)
    const { attrs, html } = components[block.name]
    for (const key of Object.keys(block.attrs)) {
      if (!attrs.includes(key)) fail(block.line, `${block.name} has no attribute "${key}"${attrs.length ? ` (use ${attrs.join(', ')})` : ''}`)
    }
    return html(block)
  }

  // the Markdown between components; at the top level, ## opens a section
  const markdown = (chunk, line, onSection, sink) => {
    let at = line
    for (const token of lex(chunk)) {
      const heading = token.type === 'heading' ? token.depth : 0
      if (heading === 1) fail(at, 'the page title comes from the frontmatter: use ## or lower here')
      if ((heading === 2 && !onSection) || (!heading && holdsSection(token))) fail(at, 'a ## heading cannot sit inside a block, a list or a quote: use ### or lower')
      if (heading === 2) onSection(inline(token.text))
      else sink(heading ? `<h${heading}>${inline(token.text)}</h${heading}>` : body.parser([token]))
      sink(flushNotes())
      at += token.raw.split('\n').length - 1
    }
  }

  const walk = (chunk, line, onSection, sink) => {
    for (const node of split(chunk, line)) {
      if (node.type === 'text') markdown(node.lines, node.line, onSection, sink)
      else sink(node.type === 'raw' ? rawBlock(node) : component(node))
      sink(flushNotes())
    }
  }
  const blocks = (chunk, line) => {
    const out = []
    walk(chunk, line, null, (html) => html && out.push(html))
    return out.join('\n')
  }

  const title = inline(meta.title)
  const summary = meta.summary ? inline(meta.summary) : ''
  const headerNotes = flushNotes()
  const tabTitle = title.replace(/<a class="ref"[\s\S]*?<\/a>|<small>[\s\S]*?<\/small>|<[^>]+>/g, '')
  const lead = []
  const sections = []
  walk(
    lines,
    start + 1,
    (html) => {
      const plain = html.replace(/<a class="ref"[\s\S]*?<\/a>/g, '').replace(/<\/?a\b[^>]*>/g, '')
      sections.push({ id: headingId(plain), html, plain, out: [] })
    },
    (html) => html && (sections.at(-1)?.out ?? lead).push(html),
  )

  for (const [id, note] of notes) if (!note.number) fail(note.line, `note [^${id}] is cited only where notes are not read, such as inside raw HTML`)

  const contents = sections.length
    ? `<nav class="toc" aria-labelledby="press-contents"><b id="press-contents">${words.contents}</b><ol>${sections.map((s) => `<li><a href="#${s.id}">${s.plain}</a></li>`).join('')}</ol></nav>`
    : ''
  const article = sections.map((s) => `<section><h2 id="${s.id}">${s.html}<a class="anchor" href="#${s.id}" aria-label="${words.link}">¶</a></h2>\n${s.out.join('\n')}${sections.length > 3 ? `<a class="up" href="#press-contents">↑ ${words.contents}</a>` : ''}</section>`).join('\n')
  const google = `${GOOGLE}family=${words.sans.replaceAll(' ', '+')}:wght@400;500;700&family=${words.serif.replaceAll(' ', '+')}:wght@700&display=swap`

  return `<!doctype html>
<html lang="${meta.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${tabTitle}</title>
<link rel="stylesheet" href="${google.replaceAll('&', '&amp;')}">
<style>:root{--sans:"${words.sans}",${words.sansFallback};--serif:"${words.serif}",${words.serifFallback}}
${read('../theme/theme.css')}</style></head>
<body><main class="page"><header><h1>${title}</h1>${summary ? `<p class="summary">${summary}</p>` : ''}${headerNotes}</header>
${lead.length ? `<div class="lead">${lead.join('\n')}</div>` : ''}
${contents}
<article>${article}</article></main>
<script>${read('../theme/page.js')}</script></body></html>
`
}

function frontmatter(lines) {
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  if (end === -1) fail(1, 'start the file with frontmatter: ---, title: and lang:, then ---')
  const meta = {}
  const lineOf = {}
  lines.slice(1, end).forEach((line, i) => {
    if (!line.trim()) return
    const m = /^(\w+):\s*(.*?)\s*$/.exec(line)
    if (!m || !['title', 'summary', 'lang'].includes(m[1])) fail(i + 2, `the frontmatter takes title, summary and lang, not "${line}"`)
    lineOf[m[1]] = i + 2
    meta[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2')
    if (m[1] === 'lang' && !Object.hasOwn(LANGS, meta.lang)) fail(i + 2, `lang must be ${Object.keys(LANGS).join(', ')}, not "${meta.lang}"`)
  })
  for (const key of ['title', 'lang']) if (!meta[key]) fail(1, `the frontmatter needs ${key}:`)
  return { meta, lineOf, start: end + 1 }
}

// takes the footnote definitions out of the lines and checks every citation
function takeNotes(lines, base, front) {
  const notes = new Map()
  const cited = new Map()
  const scan = (line, at) => {
    const prose = line.replace(/(`+)[\s\S]*?\1/g, '')
    if (/:estimate(?!\[(?:[^[\]]|\[[^\]]*\])+\])/.test(prose)) fail(at, 'write an estimate as :estimate[text] on one line')
    for (const [, id] of prose.matchAll(/\[\^([^\]\s]+)\]/g)) if (!cited.has(id)) cited.set(id, at)
  }
  for (const [text, line] of front) scan(text, line)
  let last = null
  eachLine(lines, (line, i, inCode) => {
    if (inCode) {
      last = null
      return
    }
    const m = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line)
    if (m) {
      if (notes.has(m[1])) fail(base + i, `note [^${m[1]}] is defined twice`)
      last = { text: m[2], line: base + i }
      notes.set(m[1], last)
      lines[i] = ''
    } else if (last && /^\s+\S/.test(line)) {
      last.text += ` ${line.trim()}`
      lines[i] = ''
    } else {
      last = null
      scan(line, base + i)
    }
  })
  for (const [id, line] of cited) if (!notes.has(id)) fail(line, `note [^${id}] has no definition: add "[^${id}]: ..."`)
  for (const [id, { line }] of notes) if (!cited.has(id)) fail(line, `note [^${id}] is never cited`)
  return notes
}

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
const PHRASING = new Set('a abbr b bdi bdo button cite code data del dfn em i ins kbd label mark q s samp small span strong sub sup time u var'.split(' '))
const LIST = /^\s*(?:[-*+]|\d+[.)])\s/

const tagOf = (html) => /^<(!--|[a-z][\w-]*(?=[\s/>]|$))/i.exec(html)?.[1].toLowerCase()

// where the element that starts the string ends, or -1 when it is never closed
function elementEnd(html) {
  const tag = tagOf(html)
  if (!tag) return -1
  if (tag === '!--') return html.includes('-->') ? html.indexOf('-->') + 3 : -1
  let depth = 0
  for (const m of html.matchAll(new RegExp(`<(/?)${tag}(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^'">])*?(/?)>`, 'gi'))) {
    depth += m[1] ? -1 : m[2] ? 0 : 1
    if (depth <= 0) return m.index + m[0].length
  }
  return -1
}

// the first element in the string that is still open at its end
function openTag(html) {
  let rest = html
  for (;;) {
    const at = rest.search(/<(?:!--|[a-z][\w-]*(?=[\s/>]|$))/i)
    if (at === -1) return null
    rest = rest.slice(at)
    const tag = tagOf(rest)
    const end = VOID.has(tag) ? tag.length + 1 : elementEnd(rest)
    if (end === -1) return tag
    rest = rest.slice(end)
  }
}

// a line that starts an HTML block; a line that starts with <b>so</b> is still Markdown
function startsHtml(line, inList) {
  const html = line.trimStart()
  const tag = tagOf(html)
  if (!tag || VOID.has(tag) || (line.length - html.length > 3 && !inList)) return false
  return !PHRASING.has(tag) || elementEnd(html) === -1
}

// Markdown ends HTML at a blank line, so an element with one has to start its own line
function checkHtml(lines, base) {
  const inList = lines.some((line) => LIST.test(line))
  const masked = []
  eachLine(lines, (line, _, inCode) => masked.push(inCode || (/^ {4}/.test(line) && !inList) ? 'x' : line))
  const text = masked.join('\n').replace(/(?<!`)(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?(?<!`)\1(?!`)/g, (code) => code.replace(/[^\n]/g, 'x'))
  for (let at = 0; ; ) {
    const next = text.slice(at).search(/<(?:!--|[a-z][\w-]*(?=[\s/>]))/i)
    if (next === -1) return
    at += next
    const end = VOID.has(tagOf(text.slice(at))) ? -1 : elementEnd(text.slice(at))
    const alone = !text.slice(text.lastIndexOf('\n', at) + 1, at).trim()
    const html = text.slice(at, at + Math.max(end, 0))
    const row = text.slice(0, at).split('\n').length - 1
    if (!alone && /\n\s*\n/.test(html)) fail(base + row, `<${tagOf(html)}> holds a blank line, so start it on its own line`)
    if (/(?<!\\)\|/.test(html) && inTable(masked, row)) fail(base + row, `write \\| for the bar inside <${tagOf(html)}>: a bare one ends the table cell`)
    at += end > 0 ? end : 1
  }
}

function inTable(lines, row) {
  let top = row
  while (top > 0 && lines[top - 1].trim()) top--
  return [top + 1, top + 2].some((i) => i <= row + 1 && /^[\s|:-]*-[\s|:-]*$/.test(lines[i] ?? '') && lines[i].includes('|'))
}

function takenIds(lines, noteCount) {
  const ids = new Set(['press-contents'])
  for (let n = 1; n <= noteCount; n++) ids.add(`press-note-${n}`).add(`press-ref-${n}`)
  for (const [, a, b, c] of lines.join('\n').matchAll(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) ids.add(a ?? b ?? c)
  return ids
}

const INDENTED = /^(?:[\s>]|[-*+]\s|\d+[.)]\s)+:{3,}/

const holdsSection = (token) =>
  [...(token.tokens ?? []), ...(token.items ?? [])].some((child) => (child.type === 'heading' && child.depth <= 2) || holdsSection(child))

// cuts lines into Markdown text, raw HTML and components
function split(lines, base) {
  const nodes = []
  let text = null
  let raw = null
  let block = null
  let stack = []
  const endText = () => {
    if (text) nodes.push(text)
    text = null
  }

  eachLine(lines, (line, i, inCode) => {
    const at = base + i
    if (raw) {
      raw.lines.push(line)
      if (!openTag(raw.lines.join('\n'))) raw = null
      return
    }
    if (!inCode && INDENTED.test(line)) fail(at, 'write ::: at the beginning of the line, outside lists and quotes')
    const colons = inCode ? null : /^(:{3,})(.*)$/.exec(line)
    if (block) {
      if (colons && colons[2].trim()) {
        if (colons[1].length >= stack.at(-1).length) fail(at, 'a nested block needs fewer colons than the block around it')
        stack.push({ length: colons[1].length, line: at })
      } else if (colons) {
        const closed = stack.findIndex((open) => open.length <= colons[1].length)
        if (closed === -1) fail(at, `"${line}" closes nothing: the open block has more colons`)
        stack = stack.slice(0, closed)
        if (!stack.length) {
          block = null
          return
        }
      }
      block.lines.push(line)
      return
    }
    if (colons) {
      if (!colons[2].trim()) fail(at, `"${line}" closes nothing`)
      endText()
      block = { type: 'block', line: at, lines: [], ...opening(colons[2], at) }
      stack = [{ length: colons[1].length, line: at }]
      nodes.push(block)
      return
    }
    if (!inCode && startsHtml(line, text?.lines.some((before) => LIST.test(before)))) {
      endText()
      const node = { type: 'raw', tag: tagOf(line.trimStart()), line: at, lines: [line] }
      nodes.push(node)
      if (openTag(line)) raw = node
      return
    }
    text ??= { type: 'text', line: at, lines: [] }
    text.lines.push(line)
  })
  if (raw) fail(raw.line, `<${openTag(raw.lines.join('\n'))}> is never closed`)
  if (block) fail(stack.at(-1).line, `this block is never closed: end it with ${':'.repeat(stack.at(-1).length)}`)
  endText()
  return nodes
}

function rawBlock({ tag, lines }) {
  const html = lines.join('\n')
  if (tag !== 'svg') return html
  const width = Number(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)/i.exec(html)?.[1])
  const size = width ? ` style="--min:${width > 460 ? Math.round(width * 0.85) : 0}px;--max:${Math.round(width * 1.15)}px"` : ''
  return `<div class="scroll drawing" tabindex="0"${size}>${html}</div>`
}

function opening(rest, line) {
  const name = /^([a-z]+)/.exec(rest)?.[1]
  if (!name) fail(line, `expected a component name after the colons, not "${rest.trim()}"`)
  let tail = rest.slice(name.length)
  let title = ''
  if (tail[0] === '[') {
    let depth = 0
    const end = [...tail].findIndex((c) => (c === '[' ? (depth++, false) : c === ']' && --depth === 0))
    if (end === -1) fail(line, 'the title is never closed: write :::name[Title]')
    const chars = [...tail]
    title = chars.slice(1, end).join('')
    tail = chars.slice(end + 1).join('')
  }
  tail = tail.trim()
  const attrs = {}
  if (tail) {
    if (!/^\{(\s*[a-z]+="[^"]*")*\s*\}$/.test(tail)) fail(line, `malformed attribute: write {key="value"}, not ${tail}`)
    for (const [, key, value] of tail.matchAll(/([a-z]+)="([^"]*)"/g)) attrs[key] = value
  }
  return { name, title, attrs }
}

// "- a | b | c" rows; \| is a literal bar
function cells(block, min, max) {
  const rows = []
  block.lines.forEach((text, i) => {
    if (!text.trim()) return
    const line = block.line + 1 + i
    const row = /^- /.test(text) ? text.slice(2).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|')) : []
    if (row.length < min || row.length > max || !row[0]) {
      const shape = min === max ? `${min}` : `${min} to ${max}`
      fail(line, `${block.name} rows are "- a | b" with ${shape} cells, not "${text}"`)
    }
    rows.push({ row, line })
  })
  if (!rows.length && !(block.name === 'decision' && block.title)) fail(block.line, `${block.name} has no rows`)
  return rows
}

const CHECKS = { pass: '✓', fail: '✕', unknown: '?' }

const toNumber = (text) => (text === '' ? NaN : Number(text.replaceAll(',', '')))

function highlighted(block, names) {
  const { highlight } = block.attrs
  if (highlight !== undefined && !names.includes(highlight)) fail(block.line, `highlight "${highlight}" matches no row`)
  return highlight
}

const NUMBER = /^[-−+~]?[$₩¥€£]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/

function table(token, cell, { pick = -1, recommended, className } = {}) {
  const bare = token.header.every((c) => !c.text.trim())
  const numeric = token.header.map((_, i) => {
    if (token.align[i]) return token.align[i] === 'right'
    const texts = token.rows.map((row) => row[i].text.trim()).filter((text) => !/^[-–—]?$/.test(text))
    return i > 0 && !className && texts.length > 0 && texts.every((text) => NUMBER.test(text))
  })
  const kind = (i) => [i === pick && 'pick', numeric[i] && 'num'].filter(Boolean).join(' ')
  const attr = (i, text = '') => {
    const names = [kind(i), /^[\d.,:%~/–-]+$/.test(text) && 'fit'].filter(Boolean).join(' ')
    return names ? ` class="${names}"` : ''
  }
  const head = token.header.map((c, i) => `<th${attr(i)} scope="col">${i === pick ? `<small>${recommended}</small>` : ''}${cell(c)}</th>`).join('')
  const rows = token.rows.map((row) => `<tr>${row.map((c, i) => (i === 0 && (bare || className) ? `<th scope="row">${cell(c)}</th>` : `<td${attr(i, c.text)}>${cell(c)}</td>`)).join('')}</tr>`).join('')
  return `<div class="scroll" tabindex="0"><table${className ? ` class="${className}"` : bare ? ' class="bare"' : ''}>${bare ? '' : `<thead><tr>${head}</tr></thead>`}<tbody>${rows}</tbody></table></div>`
}

function codeBlock(text, lang, words) {
  const button = `<button class="copy" type="button" data-done="${words.copied}" data-failed="${words.copyFailed}" aria-live="polite">${words.copy}</button>`
  if (lang !== 'diff') return `<div class="code">${button}<pre tabindex="0"><code>${esc(text)}</code></pre></div>`
  const lines = text.split('\n').map((line) => {
    const sign = '+- '.includes(line[0]) ? line[0] : ' '
    return { sign, code: '+- '.includes(line[0]) ? line.slice(1) : line }
  })
  markChanges(lines)
  const names = { '+': 'add', '-': 'del', ' ': 'same' }
  return `<div class="diff">${button}<ol tabindex="0">${lines.map(({ sign, code, html }) => `<li class="${names[sign]}"><span class="sign">${sign === '-' ? '−' : sign}</span><code>${html ?? esc(code)}</code></li>`).join('')}</ol></div>`
}

// inside a run of removed lines followed by as many added ones, marks what differs
function markChanges(lines) {
  for (let i = 0; i < lines.length; ) {
    const from = i
    while (lines[i]?.sign === '-') i++
    const removed = i - from
    while (lines[i]?.sign === '+') i++
    if (!removed || i - from !== removed * 2) {
      if (i === from) i++
      continue
    }
    for (let k = from; k < from + removed; k++) {
      const [a, b] = [[...lines[k].code], [...lines[k + removed].code]]
      const short = Math.min(a.length, b.length)
      let head = 0
      while (head < short && a[head] === b[head]) head++
      let tail = 0
      while (tail < short - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++
      if (head + tail === 0) continue
      const mark = (chars) => {
        const middle = chars.slice(head, chars.length - tail).join('')
        return `${esc(chars.slice(0, head).join(''))}${middle ? `<mark>${esc(middle)}</mark>` : ''}${esc(chars.slice(chars.length - tail).join(''))}`
      }
      lines[k].html = mark(a)
      lines[k + removed].html = mark(b)
    }
  }
}

const MINUTE = 60_000
const LONGEST = 240
const TIME = /^(?:(\d{4})-(\d\d)-(\d\d))?(?:(?:^| )(\d\d):(\d\d))?$/

function parseTime(text, line) {
  const m = TIME.exec(text)
  const bad = () => fail(line, `"${text}" is not a time: write 14:02, 2026-01-31 or 2026-01-31 14:02`)
  if (!m || !text) bad()
  const [, y = '2000', mo = '01', d = '01', h = '00', min = '00'] = m
  const time = new Date(`${y}-${mo}-${d}T${h}:${min}:00Z`)
  if (Number.isNaN(time.getTime()) || time.getUTCDate() !== Number(d) || Number(h) > 23) bad()
  return { time: time.getTime(), kind: `${m[1] ? 'date' : ''}${m[4] ? 'time' : ''}` }
}

function duration(ms, lang) {
  const minutes = Math.round(ms / MINUTE)
  const [size, unit] = [[10080, 'week'], [1440, 'day'], [60, 'hour'], [1, 'minute']].find(([n]) => minutes >= n && minutes % n === 0)
  if (unit === 'minute' && minutes > 60) return `${duration(Math.floor(minutes / 60) * 60 * MINUTE, lang)} ${duration((minutes % 60) * MINUTE, lang)}`
  if (unit === 'hour' && minutes > 1440) return `${duration(Math.floor(minutes / 1440) * 1440 * MINUTE, lang)} ${duration((minutes % 1440) * MINUTE, lang)}`
  return new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(minutes / size)
}

function timeline(block, rows, inline, lang) {
  const highlight = highlighted(block, rows.map(({ row }) => row[0]))
  const events = rows.map(({ row: [when, text, detail], line }) => ({ when, text, detail, line, ...parseTime(when, line) }))
  events.forEach((event, i) => {
    const before = events[i - 1]
    if (!before) return
    if (event.kind !== before.kind) fail(event.line, 'write every time in the timeline the same way')
    if (event.time < before.time) fail(event.line, `"${event.when}" is out of order: past midnight, write the date too`)
    before.gap = event.time - before.time
  })
  // the scale at which the tightest gap still fits its own text
  const scale = Math.max(0, ...events.filter((e) => e.gap).map((e) => (e.detail ? 60 : 40) / e.gap))
  const items = events.map((event) => {
    const full = (event.gap ?? 0) * scale
    const cut = full > LONGEST
    const names = [event.when === highlight && 'on', cut && 'cut'].filter(Boolean).join(' ')
    const gap = event.gap ? ` style="--gap:${Number(Math.min(full, LONGEST).toFixed(3))}px"` : ''
    return `<li${names ? ` class="${names}"` : ''}${gap}><time>${esc(event.when)}</time><i></i><div><span>${inline(event.text)}</span>${event.detail ? `<small>${inline(event.detail)}</small>` : ''}${cut ? `<em>${duration(event.gap, lang)}</em>` : ''}</div></li>`
  })
  return `<ol class="timeline">${items.join('')}</ol>`
}

function flow(block, rows, inline) {
  const highlight = highlighted(block, rows.map(({ row }) => row[0]))
  if (rows.length < 2) fail(block.line, 'flow needs at least 2 steps')
  const last = rows.at(-1)
  if (last.row[2]) fail(last.line, 'the last step leads nowhere: leave out its third cell')
  const steps = rows.map(({ row: [name, detail, next] }, i) => {
    const arrow = i < rows.length - 1 ? `<div class="to">${next ? `<small>${inline(next)}</small>` : ''}<i></i></div>` : ''
    return `<li><div class="step${name === highlight ? ' on' : ''}"><b>${inline(name)}</b>${detail ? `<small>${inline(detail)}</small>` : ''}</div>${arrow}</li>`
  })
  return `<div class="scroll" tabindex="0"><ol class="flow${rows.length <= 4 ? ' across' : ''}" style="--gaps:${rows.length - 1}">${steps.join('')}</ol></div>`
}

function sequence(block, rows, inline) {
  const highlight = highlighted(block, rows.map(({ row }) => row[2]))
  for (const { row: [from, to, message, kind], line } of rows) {
    if (!to || !message) fail(line, 'a sequence row is "- from | to | message"')
    if (kind !== undefined && (kind !== 'reply' || from === to)) fail(line, 'the fourth cell can only be "reply", on a message back to another participant')
  }
  const who = [...new Set(rows.flatMap(({ row }) => row.slice(0, 2)))]
  if (who.length < 2 || who.length > 5) fail(block.line, `sequence takes 2 to 5 participants, not ${who.length}`)
  const messages = rows.map(({ row: [from, to, message, kind] }) => {
    const [a, b] = [who.indexOf(from), who.indexOf(to)]
    const own = a === b
    // a step of its own takes the room to the next lifeline, or to the one before when it is the last
    const left = own && a === who.length - 1 ? a - 1 : Math.min(a, b)
    const span = own ? 1 : Math.abs(a - b)
    const names = [own ? 'own' : '', (own ? left < a : b < a) && 'back', kind, message === highlight && 'on'].filter(Boolean).join(' ')
    return `<li${names ? ` class="${names}"` : ''} style="grid-column:${left + 1}/span ${span + 1};--span:${span + 1}"><span class="hidden">${inline(from)}${own ? '' : ` → ${inline(to)}`}: </span><span>${inline(message)}</span><i></i></li>`
  })
  return `<div class="scroll" tabindex="0"><div class="sequence" style="--n:${who.length}"><div class="who" aria-hidden="true">${who.map((name) => `<b>${inline(name)}</b>`).join('')}</div><ol>${messages.join('')}</ol></div></div>`
}

function tree(block, inline) {
  const root = { children: [] }
  const open = [root]
  const names = []
  block.lines.forEach((text, i) => {
    if (!text.trim()) return
    const line = block.line + 1 + i
    const m = /^((?: {2})*)- (.+)$/.exec(text)
    const [name, note, ...rest] = m ? m[2].split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|')) : []
    if (!name || rest.length) fail(line, `tree rows are "- name | note", two spaces deeper for each level, not "${text}"`)
    const depth = m[1].length / 2
    if (depth > open.length - 1) fail(line, 'this row is more than one level below the row before it')
    open.length = depth + 1
    const node = { name, note, children: [] }
    open.at(-1).children.push(node)
    open.push(node)
    names.push(name)
  })
  if (!names.length) fail(block.line, 'tree has no rows')
  const highlight = highlighted(block, names)
  const list = (nodes) => nodes.map(({ name, note, children }) => `<li><div${name === highlight ? ' class="on"' : ''}><span>${inline(name)}</span>${note ? `<small>${inline(note)}</small>` : ''}</div>${children.length ? `<ul>${list(children)}</ul>` : ''}</li>`).join('')
  return `<ul class="tree">${list(root.children)}</ul>`
}

const PLOT = 200
const LABEL = 20

// about five round values that cover the data; the axis starts at zero unless that would flatten the line
function axis(values) {
  const [min, max] = [Math.min(...values), Math.max(...values)]
  const low = min >= 0 && min < max * 0.7 ? 0 : min
  const range = Math.max(max, low) - low || Math.abs(max) || 1
  const power = 10 ** Math.floor(Math.log10(range / 4))
  const step = [1, 2, 5, 10].find((n) => n * power * 4 >= range * 0.999) * power
  const from = Math.floor(low / step + 1e-9)
  const to = Math.max(Math.ceil(max / step - 1e-9), from + 1)
  const digits = Math.min(20, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toFixed(digits)))
}

const textWidth = (text) => [...text].reduce((sum, c) => sum + (c > '\u2e80' ? 14 : 8), 0)

// the points whose x labels fit side by side in a plot this wide, the most important first
function fitting(points, order, width) {
  const taken = []
  return new Set(order.filter((i) => {
    const size = textWidth(points[i].label)
    const start = points[i].at * width - size * anchor(points[i].at)
    if (taken.some(([a, b]) => start < b + 12 && start + size > a - 12)) return false
    taken.push([start, start + size])
    return true
  }))
}
// how much of a label sits left of its point, so that none leaves the plot
const anchor = (at) => (at < 0.08 ? 0 : at > 0.92 ? 1 : 0.5)

function lineChart(block, rows, inline, axisNote) {
  const highlight = highlighted(block, rows.map(({ row }) => row[0]))
  const count = rows[0].row.length - 1
  const series = block.attrs.series?.split('|').map((name) => name.trim()) ?? ['']
  if (series.length !== count) fail(block.line, `${count} ${count === 1 ? 'value' : 'values'} in a row, but ${block.attrs.series === undefined ? 'no series names' : `${series.length} in series`}: write series="A | B"`)
  if (rows.length < 2) fail(block.line, 'line needs at least 2 points')

  const timed = rows.every(({ row }) => TIME.test(row[0]))
  const points = rows.map(({ row: [x, ...texts], line }, i) => {
    if (texts.length !== count) fail(line, `this row has ${texts.length} values and the first has ${count}`)
    const values = texts.map(toNumber)
    const bad = values.findIndex((value) => !Number.isFinite(value))
    if (bad !== -1) fail(line, `a line needs numbers, not "${texts[bad]}"`)
    return { x, texts, values, line, ...(timed ? parseTime(x, line) : { time: i }) }
  })
  points.forEach((point, i) => {
    if (!i) return
    if (point.kind !== points[0].kind) fail(point.line, 'write every time in the line the same way')
    if (point.time <= points[i - 1].time) fail(point.line, `"${point.x}" is out of order`)
  })
  const [first, last] = [points[0], points.at(-1)]
  for (const point of points) point.at = (point.time - first.time) / (last.time - first.time)

  // what every date shares is written once, below the first label
  const shared = timed && (points.every((p) => p.x.length === 16 && p.x.slice(0, 10) === first.x.slice(0, 10)) ? 11 : points.every((p) => p.x.length >= 10 && p.x.slice(0, 4) === first.x.slice(0, 4)) ? 5 : 0)
  for (const point of points) point.label = point.x.slice(shared || 0)

  const ticks = axis(points.flatMap((p) => p.values))
  const y = (value) => Number(((1 - (value - ticks[0]) / (ticks.at(-1) - ticks[0])) * PLOT).toFixed(2))
  const percent = (at) => `${Number((at * 100).toFixed(2))}%`
  const lines = series.map((_, s) => `<polyline points="${points.map((p) => `${Number((p.at * 100).toFixed(2))},${y(p.values[s])}`).join(' ')}"/>`).reverse().join('')

  const chosen = points.findIndex((p) => p.x === highlight)
  let dot = ''
  if (chosen !== -1) {
    const { at, values, texts } = points[chosen]
    const around = [points[chosen - 1], points[chosen + 1]].filter(Boolean)
    const below = around.every((p) => p.values[0] > values[0]) && y(values[0]) < PLOT - 30
    const value = chosen === points.length - 1 ? '' : `<b${below ? ' class="below"' : ''} style="--shift:${-100 * anchor(at)}%">${esc(texts[0])}</b>`
    dot = `<span class="dot" style="left:${percent(at)};top:${y(values[0])}px">${value}</span>`
  }

  const ends = series.map((name, s) => ({ name, text: last.texts[s], s, top: y(last.values[s]) - LABEL / 2 })).sort((a, b) => a.top - b.top)
  ends.forEach((end, i) => i && (end.top = Math.max(end.top, ends[i - 1].top + LABEL)))
  ends.toReversed().forEach((end, i, all) => (end.top = Math.min(end.top, i ? all[i - 1].top - LABEL : PLOT + 4 - LABEL / 2)))

  const stride = Math.max(1, Math.ceil((points.length - 1) / 6))
  const others = [...points.keys()].filter((i) => i % stride === 0)
  const order = [...new Set([chosen, 0, points.length - 1, ...others])].filter((i) => i >= 0)
  const [wide, narrow] = [fitting(points, order, 500), fitting(points, order, 210)]
  const xs = points.map(({ label, at }, i) => (wide.has(i) ? `<span class="${[i === chosen && 'on', !narrow.has(i) && 'extra'].filter(Boolean).join(' ')}" style="left:${percent(at)};--shift:${-100 * anchor(at)}%">${esc(label)}</span>` : '')).join('')

  const digits = Math.max(...ticks.map((t) => String(t).split('.')[1]?.length ?? 0))
  const format = (value) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: 20 })
  const spoken = series.map((name, s) => `${name ? `${name}: ` : ''}${points.map((p) => `${p.x} ${p.texts[s]}`).join(', ')}`).join('; ')
  return `<div class="line" role="img" aria-label="${esc(spoken)}"><div class="ticks">${ticks.map((t) => `<span style="top:${y(t) - LABEL / 2}px">${format(t)}</span>`).join('')}</div><div class="plot" style="height:${PLOT}px">${ticks.map((t) => `<hr style="top:${y(t)}px">`).join('')}<svg viewBox="0 0 100 ${PLOT}" preserveAspectRatio="none">${lines}</svg>${points.length <= 60 ? points.map((p) => `<i style="left:${percent(p.at)}"></i>`).join('') : ''}${dot}</div><div class="ends">${ends.map(({ name, text, s, top }) => `<span${s ? '' : ` class="${chosen === points.length - 1 ? 'main on' : 'main'}"`} style="top:${top}px">${name ? `${inline(name)} ` : ''}<b>${esc(text)}</b></span>`).join('')}</div><div class="xs">${xs}</div>${shared ? `<div class="shared">${esc(first.x.slice(0, shared - 1))}</div>` : ''}</div>${ticks[0] > 0 || ticks.at(-1) < 0 ? `<p class="src">${axisNote(format(ticks[0]))}</p>` : ''}`
}

const [input, output = input?.replace(/(\.md)?$/, '.html')] = process.argv.slice(2)
if (!input) {
  console.error('usage: node render.mjs <file.md> [file.html]')
  process.exit(2)
}
try {
  writeFileSync(output, render(readFileSync(input, 'utf8')))
  console.log(output)
} catch (error) {
  if (error.code === undefined && !(error instanceof SourceError)) throw error
  console.error(error instanceof SourceError ? `${input}:${error.line}: ${error.message}` : error.message)
  process.exit(1)
}
