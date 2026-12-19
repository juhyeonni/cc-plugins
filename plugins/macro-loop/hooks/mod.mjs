// The band's glue (#108): turns the engine's events into band.mjs events, keeps the state in
// module memory, and draws AbovePrompt from render() as a table, one row per Issue (D3, D17).
// The band only observes: every hook here returns what its next(e) settled to, and a parse failure never
// changes that.
import { offerGoalTool, registerGoal } from './goal.mjs'
import { registerMode, showModeFrom, showSavedMode } from './mode.mjs'
import { GAP, LINK_COLUMNS, initial, reduce, render, repoOf, signature } from './band.mjs'

// Color only repeats the symbol; the stage, round and time are dim (D4).
const TONE = { run: 'suggestion', you: 'warning', other: 'inactive', unknown: 'error', done: 'success' }
const TONED = ['symbol', 'track', 'action']
const DIM = ['stage', 'round', 'time']

const NODE = /^(?:.*[\/\\])?node(?:\.exe)?$/
const GH = /^(?:.*\/)?gh$/
const GH_API = /\bgh\s+api\b/
const PULLS_PATH = /^(?:https:\/\/[^\/]+\/|\/)?repos\/\S+?\/pulls$/
const PR_URL = /\/pull\/(\d+)/
// The new PR's head branch, `<owner>:` left off; `implement` names it <n>-<slug> (#417).
const HEAD = /^head=(?:[\w-]+:)?(.*)$/
const MERGE = /repos\/\S+?\/pulls\/([^\s\/]+)\/merge(?=["'\s;|&)`]|$)/g
const MERGE_PATH = /^(?:https:\/\/[^\/]+\/|\/)?repos\/\S+?\/pulls\/([^\s\/]+)\/merge$/
// What may stand before a command's name: a variable set for it, or a shell keyword.
const BEFORE_NAME = /^(?:[A-Za-z_]\w*=[^]*|!|\{|if|then|else|elif|do|while|until|time)$/
// What only a merge prints, and what gh prints for a refused call.
const MERGED = /Pull Request successfully merged/
// What lets a command succeed though a call in it failed: `;`, a pipe, `||`, `&`, a new line, a
// backtick, `!` or a substitution. `&&` and a redirect such as 2>&1 do not.
const HIDES_EXIT = /[;|\n`]|(?<![&>])&(?![&>])|(?:^|&&)\s*!\s|[$<]\(/
const JQ_TEXT = /(?:--jq|-q)[=\s]+'[^']*'/g
const HTTP_ERROR = /\(HTTP \d{3}\)/
// trust.mjs prints these keys under `issue` only for a goal's tracking Issue (#218, #220).
const TRACKING = ['queue', 'queueWarnings', 'records', 'recordWarnings', 'summary']
// An Issue's label added (POST .../labels with labels[]=name) or removed (DELETE .../labels/name).
const LABELS_PATH = /^(?:https:\/\/[^\/]+\/|\/)?repos\/[^\s/]+\/[^\s/]+\/issues\/(\d+)\/labels(?:\/([^\s/?]+))?(?:\?.*)?$/

// The agents `verify` starts, and what their identifier lines name (#433).
const VERIFIER = 'macro-loop:verifier'
const REVIEWER = 'macro-loop:security-reviewer'
const ISSUE_LINE = /^Issue: #(\d+)\s*$/m
const HEAD_LINE = /^Head: ([0-9a-f]{7,40})\s*$/m

// Lost on a hot reload, and so is the timer, until the next event restarts it (D10).
let state = initial()
// The needs-decision label's name, from the last trust.mjs output's config (#240).
let needsDecision = 'needs-decision'
let lastSig = ''
let timer = null
// The origin remote's { owner, repo }, null when it is no GitHub remote (D15). Read once per
// session (and per load), at the first band drawn, so a session with no macro-loop activity
// runs nothing; not awaited, so no hook waits on git, and the band redraws once it is read.
let repo = null
let reading = null

function readRemote($) {
  reading ??= (async () => {
    try {
      // Absent, cwd is the session's anyway.
      const cwd = await $.session.cwd().catch(() => undefined)
      const r = await $.process.run(['git', 'remote', 'get-url', 'origin'], cwd ? { cwd, timeoutMs: 5_000 } : { timeoutMs: 5_000 })
      repo = r.exitCode === 0 ? repoOf(r.stdout) : null
    } catch {
      repo = null
    }
    if (repo) await redraw($)
  })().catch(() => {})
}

async function feed($, ev) {
  const s = reduce(state, ev)
  if (s === state) return
  state = s
  await redraw($)
}

async function redraw($) {
  if ((await $.session.surfaces()).length === 0) return
  const shown = state.cur || state.waiting.length > 0
  if (shown) readRemote($)
  if (!shown && timer) {
    timer.cancel()
    timer = null
  }
  // Started lazily: a reload drops timers and no session.start follows it.
  if (shown && !timer) timer = $.clock.every(60_000, () => { redraw($).catch(() => {}) })
  const sig = signature(state, await $.clock.now(), repo)
  if (sig === lastSig) return
  lastSig = sig
  $.ui.invalidate('ui.render')
}

// The last stdout line that parses as a JSON object passing `ok`, or null.
function lastJson(out, ok) {
  const lines = String(out).split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (!line.startsWith('{')) continue
    try {
      const o = JSON.parse(line)
      if (o && typeof o === 'object' && !Array.isArray(o) && ok(o)) return o
    } catch {}
  }
  return null
}

// Whether a command that succeeded means every gh call in it did. A $(...) hides the exit code
// only of what is in it, and a jq filter's pipe is no shell pipe.
const exitCounts = (cmd) => !HIDES_EXIT.test(cmd.trim().replace(/\\\n/g, ' ').replace(JQ_TEXT, '').replace(/\$\([^()]*\)/g, (s) => (GH_API.test(s) ? ';' : '')))

// The commands the shell runs in `cmd`, substitutions included, each as its words with the quotes
// off. A heredoc's text is no command (#422).
function shellCommands(cmd) {
  const found = []
  let i = 0
  // The heredocs opened on this line; their text starts on the next.
  let heredocs = []
  const skipHeredocs = () => {
    for (const { tabs, tag } of heredocs) {
      let line
      do {
        const to = cmd.indexOf('\n', i + 1)
        line = cmd.slice(i + 1, to < 0 ? cmd.length : to)
        i = to < 0 ? cmd.length : to
      } while (i < cmd.length && (tabs ? line.replace(/^\t+/, '') : line) !== tag)
    }
    heredocs = []
  }
  const scan = (end) => {
    let words = []
    let word = null
    let quoted = false
    // The next word is a redirect's target, not one of the command's.
    let target = false
    const add = (text) => { word = (word ?? '') + text }
    const endWord = () => {
      if (word === null) return
      if (!target) words.push(word)
      word = null
      target = false
    }
    const redirect = () => {
      if (/^\d+$/.test(word ?? '')) word = null
      endWord()
      target = true
    }
    const endCommand = () => {
      endWord()
      if (words.length) found.push(words)
      words = []
      target = false
    }
    const substitution = (from, close) => {
      i = from
      scan(close)
      add('$')
    }
    for (; i < cmd.length && (quoted || cmd[i] !== end); i++) {
      const c = cmd[i]
      if (c === '\\') {
        i++
        // Inside "..." a backslash stays unless it escapes one of these, as in "C:\x".
        if (cmd[i] !== '\n') add((quoted && !/[$`"\\]/.test(cmd[i] ?? '') ? c : '') + (cmd[i] ?? ''))
      } else if (c === '"') {
        quoted = !quoted
        add('')
      } else if (c === '`') substitution(i + 1, '`')
      else if (c === '$' && cmd[i + 1] === '(') substitution(i + 2, ')')
      else if (quoted) add(c)
      else if (c === '$' && cmd[i + 1] === "'") {
        // Unlike a plain '...', a $'...' string holds escapes, \' included.
        const text = cmd.slice(i + 2).match(/^(?:[^'\\]|\\[^])*/)[0]
        add(text)
        i += 2 + text.length
      } else if (c === "'") {
        const close = cmd.indexOf("'", i + 1)
        const to = close < 0 ? cmd.length : close
        add(cmd.slice(i + 1, to))
        i = to
      } else if (c === '#' && word === null) {
        while (i + 1 < cmd.length && cmd[i + 1] !== '\n') i++
      } else if (cmd.startsWith('<<<', i)) {
        redirect()
        i += 2
      } else if (cmd.startsWith('<<', i)) {
        endWord()
        const open = cmd.slice(i).match(/^<<(-?)[ \t]*\\?(["']?)([\w.-]+)\2/)
        // A tag it cannot read: what follows may be text.
        if (!open) i = cmd.length
        else {
          heredocs.push({ tabs: open[1] === '-', tag: open[3] })
          i += open[0].length - 1
        }
      } else if (c === '<' || c === '>') {
        redirect()
        if (cmd[i + 1] === '&') i++
      } else if (/[;|&()\n]/.test(c)) {
        endCommand()
        if (c === '\n') skipHeredocs()
      } else if (/\s/.test(c)) endWord()
      else add(c)
    }
    endCommand()
  }
  scan()
  return found
}

// The same commands, each from its name on.
const commandsRun = (cmd) => shellCommands(cmd).map((words) => words.slice(words.findIndex((w) => !BEFORE_NAME.test(w))))

// The arguments of each run of macro-loop's script `name`, by node or by itself (#436).
function scriptRuns(commands, name) {
  return commands.flatMap(([first, ...rest]) => {
    const words = NODE.test(first) ? rest.slice(rest.findIndex((w) => !w.startsWith('-'))) : [first, ...rest]
    return words[0]?.split(/[\/\\]/).pop() === name ? [words.slice(1)] : []
  })
}

// The values an option has in `args`, as `--name value` or `--name=value`; `-Xvalue` for a short one.
function optionValues(args, ...names) {
  return args.flatMap((w, i) => {
    if (names.includes(w)) return i + 1 < args.length ? [args[i + 1]] : []
    const name = names.find((n) => w.startsWith(n.startsWith('--') ? `${n}=` : n))
    return name ? [w.slice(name.length + (name.startsWith('--') ? 1 : 0))] : []
  })
}

const numberOption = (args, ...names) => num(Number(optionValues(args, ...names).find((v) => /^\d+$/.test(v))))

// Each `gh api` call the shell runs: its arguments, its method (undefined when not given) and its fields.
function apiCalls(commands) {
  return commands.flatMap(([gh, api, ...args]) => (GH.test(gh) && api === 'api'
    ? [{ args, method: optionValues(args, '-X', '--method').at(-1), fields: optionValues(args, '-f', '-F', '--raw-field', '--field') }]
    : []))
}

const pathMatch = (call, path) => call.args.map((w) => w.match(path)).find(Boolean)

const num = (v) => (Number.isInteger(v) && v > 0 ? v : null)

// The band events one main-loop Bash call gives: a stage check, a trust check, a PR created
// or merged, the Issues a run carries and its report (#239).
export function bashEvents(command, r, at) {
  const cmd = String(command ?? '')
  const out = typeof r.result?.stdout === 'string' ? r.result.stdout : (r.text ?? '')
  const evs = []
  const commands = commandsRun(cmd)
  const calls = apiCalls(commands)
  const checked = scriptRuns(commands, 'stage.mjs').map((args) => numberOption(args, '--issue')).find(Boolean)
  if (checked) {
    const o = r.isError ? null : lastJson(out, (x) => typeof x.stage === 'string')
    evs.push(o
      ? { type: 'stage', issue: checked, ok: true, stage: o.stage, why: String(o.why ?? ''), at }
      : { type: 'stage', issue: checked, ok: false, at })
  }
  if (!r.isError && scriptRuns(commands, 'trust.mjs').some((args) => numberOption(args, '--pr', '--issue'))) {
    const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
    const o = lastJson(out, (x) => (isObj(x.pr) && num(x.pr.number) !== null) || (isObj(x.issue) && num(x.issue.number) !== null))
    const conf = lastJson(out, (x) => isObj(x.config))?.config
    const name = isObj(conf?.labels) && isObj(conf.labels.state) ? conf.labels.state.needsDecision : undefined
    if (typeof name === 'string' && name) needsDecision = name
    if (o) {
      const pr = isObj(o.pr) ? o.pr : null
      const issue = isObj(o.issue) ? o.issue : null
      evs.push({
        type: 'trust', pr: num(pr?.number), round: pr?.round ?? null, issue: num(issue?.number) ?? num(pr?.closes),
        // undefined: the output named no Issue, so the spec seen before stays.
        spec: issue ? issue.spec ?? null : undefined,
        head: pr?.head ?? null, verdict: pr?.lastVerdict ?? null, tracking: TRACKING.some((k) => Object.hasOwn(issue ?? {}, k)), at,
      })
    }
  }
  // The report ends the run whether or not it printed.
  const runs = scriptRuns(commands, 'execute.mjs')
  if (runs.some((args) => args.some((w) => /^--report(?:=|$)/.test(w)))) evs.push({ type: 'report', at })
  else if (!r.isError && runs.length) {
    const o = lastJson(out, (x) => Array.isArray(x.run))
    if (o) evs.push({ type: 'execute', run: o.run, at })
  }
  const creates = r.isError ? [] : calls.filter((c) => c.method === 'POST' && pathMatch(c, PULLS_PATH))
  if (creates.length) {
    const text = String(out).trim()
    const m = text.match(PR_URL)
    const pr = m ? Number(m[1]) : /^\d+$/.test(text) ? Number(text) : null
    // A command with several heads does not say which one the number is for.
    const heads = creates.flatMap((c) => c.fields.map((f) => f.match(HEAD)).filter(Boolean))
    const issue = heads.length === 1 ? num(Number(/^(\d+)-/.exec(heads[0][1])?.[1])) : null
    if (num(pr) !== null) evs.push({ type: 'pr', pr, issue, at })
  }
  const merges = r.isError ? [] : [...new Set(calls.flatMap((c) => (c.method === 'PUT' && pathMatch(c, MERGE_PATH)?.[1]) || []))]
  if (merges.length && !HTTP_ERROR.test(`${out}\n${r.result?.stderr ?? ''}`)) {
    const named = new Set([...cmd.matchAll(MERGE)].map((m) => m[1]))
    // With the exit code hidden, the message proves a merge only when there is one to mean.
    if (exitCounts(cmd) || (named.size === 1 && MERGED.test(out))) {
      for (const pr of merges.map(Number)) if (num(pr) !== null) evs.push({ type: 'merged', pr, at })
    }
  }
  const labelCall = !r.isError && calls.find((c) => pathMatch(c, LABELS_PATH))
  if (labelCall) {
    const [, issue, label] = pathMatch(labelCall, LABELS_PATH)
    const name = (s) => { try { return decodeURIComponent(s) } catch { return s } }
    if (label && labelCall.method === 'DELETE' && name(label) === needsDecision) evs.push({ type: 'held', issue: Number(issue), held: false, at })
    else if (!label && (labelCall.method ?? 'POST') === 'POST' && labelCall.fields.includes(`labels[]=${needsDecision}`)) evs.push({ type: 'held', issue: Number(issue), held: true, at })
  }
  return evs
}

// The band event of an Agent call that left a verifier or a security reviewer running in the
// background, or null. One that ran in the foreground has ended by the time its call answers.
// The engine's `agent.spawn` and `agent.report` would say the same, but an event name a build
// does not know keeps the whole module from loading there (#433 D1, D8).
export function agentEvent(e, r, at) {
  const id = r.result?.status === 'async_launched' ? r.result.agentId : null
  if (!id) return null
  const prompt = String(e.prompt ?? '')
  const issue = num(Number(ISSUE_LINE.exec(prompt)?.[1]))
  const head = HEAD_LINE.exec(prompt)?.[1]
  if (e.subagent_type === VERIFIER && issue) return { type: 'agentStart', id, kind: 'verify', issue, at }
  if (e.subagent_type === REVIEWER && head) return { type: 'agentStart', id, kind: 'review', head, at }
  return null
}

/** @type {import('claude-code').Register} */
export const register = (on) => {
  registerGoal(on)
  registerMode(on)

  on('skill.prompt', async ($, e, next) => {
    const r = await next(e)
    try {
      await feed($, { type: 'skill', skill: e.skill, at: await $.clock.now() })
    } catch {}
    return r
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId) return next(e)
    const r = await next(e)
    try {
      const at = await $.clock.now()
      const r2 = /** @type {any} */ (r)
      // A backgrounded or interrupted command has no answer to read yet.
      if (e.tool === 'Bash' && r2.deny === undefined && !r2.result?.backgroundTaskId && r2.result?.interrupted !== true) {
        for (const ev of bashEvents(e.command, r2, at)) await feed($, ev)
        if (!r2.isError) showModeFrom($, e.command, r2.result?.stdout ?? r2.text)
      }
      const started = e.tool === 'Agent' && agentEvent(e, r2, at)
      if (started) await feed($, started)
    } catch {}
    return r
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    try {
      const at = await $.clock.now()
      // Only an agent the band follows changes it.
      await feed($, e.agentId ? { type: 'agentTurn', id: e.agentId, at } : { type: 'turnStart', at })
    } catch {}
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    try {
      const at = await $.clock.now()
      await feed($, e.agentId ? { type: 'agentEnd', id: e.agentId, at } : { type: 'turnEnd', at })
    } catch {}
    return next(e)
  })

  // A new session may run in another checkout: its remote is read afresh.
  on('session.start', async ($, e, next) => {
    reading = null
    repo = null
    try {
      await offerGoalTool($)
    } catch {}
    showSavedMode($).catch(() => {})
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    try {
      await feed($, { type: 'sessionEnd', reason: e.reason, at: await $.clock.now() })
    } catch {}
    return next(e)
  })

  // The engine keeps the last answer until invalidated, so the old band stays up meanwhile.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    let out = null
    try {
      out = render(state, { isWorking: e.props.isWorking, now: await $.clock.now(), columns: e.props.bodyColumns, repo })
    } catch {}
    if (!out) return next(e)
    const { Box, Link, Text } = $.ui.resolve(e)
    // Each column a fixed width, so a cell that grows never moves the next (D17). The stage
    // is dim beside the track; the symbol, track and action carry the row's tone (D4). The
    // Issue number and each document are links (D15).
    const cell = (r, i, c) => {
      // One line, clipped: a terminal that draws a link as its label and full URL keeps the table.
      const box = (...children) => h(Box, { key: `r${i}-${c.col}`, width: c.width, height: 1, overflow: 'hidden', flexShrink: 0 }, ...children)
      // A child's tree prefix sits before its number, outside the link (#241 D2).
      if (c.href && c.branch) return box(h(Text, {}, c.branch), h(Link, { href: c.href, label: c.text.slice(c.branch.length) }))
      if (c.href) return box(h(Link, { href: c.href, label: c.text }))
      const style = DIM.includes(c.col) ? { dimColor: true } : TONED.includes(c.col) ? { color: TONE[r.tone] } : {}
      return box(h(Text, { ...style, wrap: 'truncate-end' }, c.text))
    }
    const group = (r, i, cells) => h(Box, { flexDirection: 'row', columnGap: GAP, flexShrink: 0 }, ...cells.map((c) => cell(r, i, c)))
    // The documents sit at the band's right edge; a filler of at least GAP cells keeps them
    // apart from the rest, so the width layout() worked out still fits.
    const rowsDrawn = out.rows.map((r, i) => {
      const docs = r.cells.filter((c) => LINK_COLUMNS.includes(c.col))
      const rest = r.cells.filter((c) => !LINK_COLUMNS.includes(c.col))
      if (!docs.length) return h(Box, { key: `r${i}` }, group(r, i, rest))
      return h(Box, { key: `r${i}`, flexDirection: 'row', width: e.props.bodyColumns },
        group(r, i, rest), h(Box, { key: `r${i}-fill`, flexGrow: 1, minWidth: GAP }), group(r, i, docs))
    })
    if (out.more) rowsDrawn.push(h(Box, { key: 'more' }, h(Text, { dimColor: true, wrap: 'truncate-end' }, out.more)))
    return h(Box, { flexDirection: 'column' }, ...rowsDrawn)
  })
}
