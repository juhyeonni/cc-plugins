import { readFileSync, writeFileSync } from 'node:fs'
import { Marked } from '../vendor/marked/marked.esm.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const GOOGLE = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&'
const LANGS = {
  ko: {
    sans: 'Noto Sans KR', serif: 'Noto Serif KR', sansFallback: '"Apple SD Gothic Neo","Malgun Gothic",sans-serif', serifFallback: 'AppleMyungjo,Batang,serif',
    contents: '목차', estimate: '추정', recommended: '추천', decision: '결정이 필요합니다', source: '출처', copy: '복사', copied: '복사됨', copyFailed: '복사하지 못함', note: '주석', back: '본문으로', link: '이 제목의 링크',
  },
  en: {
    sans: 'Source Sans 3', serif: 'Source Serif 4', sansFallback: 'system-ui,sans-serif', serifFallback: 'Georgia,serif',
    contents: 'Contents', estimate: 'Estimate', recommended: 'Recommended', decision: 'Decision needed', source: 'Source', copy: 'Copy', copied: 'Copied', copyFailed: 'Copy failed', note: 'Note', back: 'Back to text', link: 'Link to this heading',
  },
  ja: {
    sans: 'Noto Sans JP', serif: 'Noto Serif JP', sansFallback: '"Hiragino Sans","Yu Gothic",sans-serif', serifFallback: '"Hiragino Mincho ProN","Yu Mincho",serif',
    contents: '目次', estimate: '推定', recommended: '推奨', decision: '判断が必要です', source: '出典', copy: 'コピー', copied: 'コピーしました', copyFailed: 'コピーできません', note: '注', back: '本文へ', link: 'この見出しへのリンク',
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
          const number = Number(value.replaceAll(',', ''))
          if (value === '' || !Number.isFinite(number) || number < 0) fail(line, `a bar needs a number of zero or more, not "${value}"`)
          return { name, value, number, note }
        })
        const highlight = highlighted(block, rows.map((r) => r.name))
        const max = Math.max(...rows.map((r) => r.number)) || 1
        return figure(block, () => `<div class="bars">${rows.map((r) => `<span>${inline(r.name)}</span><div><i${r.name === highlight ? ' class="on"' : ''} style="--r:${(r.number / max).toFixed(4)}"></i><b>${esc(r.value)}</b>${r.note ? `<small>${inline(r.note)}</small>` : ''}</div>`).join('')}</div>`)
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
  const article = sections.map((s) => `<section><h2 id="${s.id}">${s.html}<a class="anchor" href="#${s.id}" aria-label="${words.link}">¶</a></h2>\n${s.out.join('\n')}</section>`).join('\n')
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

function highlighted(block, names) {
  const { highlight } = block.attrs
  if (highlight !== undefined && !names.includes(highlight)) fail(block.line, `highlight "${highlight}" matches no row`)
  return highlight
}

function table(token, cell, { pick = -1, recommended, className } = {}) {
  const bare = token.header.every((c) => !c.text.trim())
  const kind = (i) => [i === pick && 'pick', token.align[i] === 'right' && 'num'].filter(Boolean).join(' ')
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

function parseTime(text, line) {
  const m = /^(?:(\d{4})-(\d\d)-(\d\d))?(?:(?:^| )(\d\d):(\d\d))?$/.exec(text)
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
