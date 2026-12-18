// The dim row under the status line that says where macro-loop's records go: `macro-loop: local` or
// `macro-loop: GitHub`. Not $.ui.status, which draws every line with a warning sign. It shows what scripts/records.mjs printed and never works the mode out itself,
// so it cannot differ from what a run uses. `differs` in that output adds `(this run)`. Nobody chose, or the script failed: no line.
const SCRIPT = /(?:^|[\s"'\/\\])records\.mjs(?=["'\s]|$)/
const LABEL = { local: 'macro-loop: local', github: 'macro-loop: GitHub' }

let label

function modeIn(out) {
  for (const line of String(out).split(/\r?\n/).reverse()) {
    try {
      const o = JSON.parse(line)
      if (o && typeof o === 'object' && 'mode' in o && 'dir' in o) return o
    } catch {}
  }
  return null
}

function show($, o) {
  const next = LABEL[o?.mode] && `${LABEL[o.mode]}${o.differs === true ? ' (this run)' : ''}`
  if (next === label) return
  label = next
  $.ui.invalidate('ui.render')
}

// At the session's start: the saved choice. Not awaited by the hook, so no start waits on git.
export async function showSavedMode($) {
  const cwd = await $.session.cwd().catch(() => undefined)
  const r = await $.process.run(['node', `${$.plugin.root}/scripts/records.mjs`], { ...(cwd ? { cwd } : {}), timeoutMs: 5_000 })
  show($, r.exitCode === 0 ? modeIn(r.stdout) : null)
}

// After a run or init called the script: the mode it printed.
export function showModeFrom($, command, stdout) {
  if (!SCRIPT.test(String(command ?? ''))) return
  const o = modeIn(stdout)
  if (o) show($, o)
}

export function registerMode(on) {
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const line = await next(e)
    if (!label || e.props.maxRows < 2) return line
    const { Box, Text } = $.ui.resolve(e)
    return h(Box, { flexDirection: 'column' }, line, h(Text, { dimColor: true, wrap: 'truncate-end' }, label))
  })
}
