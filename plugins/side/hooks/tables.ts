// The engine sizes a Markdown table to the terminal, not to the pane, and Markdown takes no width.
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u
const SEPARATOR = /^ {0,3}\|?( *:?-+:? *\|)+( *:?-+:? *)?$/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

const cellWidth = (text: string) =>
  [...text.replace(/\*\*|`/g, '')].reduce((sum, c) => sum + (WIDE.test(c) ? 2 : 1), 0)

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim())

const tableWidth = (rows: string[][]) =>
  rows[0]!.reduce((sum, _, i) => sum + Math.max(...rows.map(r => cellWidth(r[i] ?? ''))) + 3, 1)

const asList = ([head, ...body]: string[][]) =>
  body
    .map(([first, ...rest]) =>
      [`- ${first || '—'}`, ...rest.flatMap((c, i) => (c ? [`  - ${head![i + 1]}: ${c}`] : []))].join('\n'),
    )
    .join('\n')

export const fitTables = (markdown: string, columns: number) => {
  const lines = markdown.split('\n')
  const out: string[] = []
  let fence = ''

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const mark = FENCE.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark?.startsWith(fence) && line.trim() === mark) fence = ''

    const next = lines[i + 1]
    if (fence || !line.includes('|') || !next?.includes('|') || !SEPARATOR.test(next)) {
      out.push(line)
      continue
    }

    let end = i + 2
    while (lines[end]?.includes('|')) end++
    const rows = [line, ...lines.slice(i + 2, end)].map(cells)
    const isKept = rows.length === 1 || tableWidth(rows) <= columns
    out.push(...(isKept ? lines.slice(i, end) : [asList(rows)]))
    i = end - 1
  }

  return out.join('\n')
}
