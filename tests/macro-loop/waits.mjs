// Per macro-loop stage: machine time, time waiting for a person, and stops, from session
// transcripts (#380). Prints aggregates only: no names, paths, ids or conversation text.
// Usage: node waits.mjs [--projects <dir>]... [--since YYYY-MM-DD]
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const STAGES = ['triage', 'grilling', 'research', 'ui-placement', 'spec', 'implement', 'open-pr', 'verify', 'status', 'next', 'quick', 'init', 'goal', 'execute', 'execute-run']
const RUNS = ['goal', 'execute', 'execute-run']
const NESTED = ['research', 'ui-placement']
const CAUSES = ['question', 'commitPush', 'permission', 'error', 'nextCommand', 'other']
const AWAY = 15
const OTHER_AWAY = [5, 30]
const FEW = 10
const MID_RUN = 1
const OUTSIDE = 'outside'

export function measure(roots, { since = '2026-11-27' } = {}) {
  const seen = new Set()
  const sessions = sessionFiles(roots)
    .map((file) => readSession(file, seen))
    .filter(Boolean)
  const recent = sessions.filter((s) => s.date >= since)
  const names = [...new Set(sessions.flatMap((s) => Object.keys(s.stages)))].sort()
  const row = (pick) => {
    const parts = recent.map(pick).filter(Boolean)
    const few = sum(parts, (p) => p.invocations) < FEW
    return { ...total(few ? sessions.map(pick).filter(Boolean) : parts), allDates: few }
  }
  return {
    since,
    stages: Object.fromEntries(names.map((n) => [n, row((s) => s.stages[n])])),
    full: row((s) => (isFull(s) ? merge(Object.values(s.stages).filter((p) => p.name !== OUTSIDE)) : null)),
  }
}

const isFull = (s) => ['implement', 'verify'].every((n) => s.stages[n]) && Boolean(s.stages.grilling || s.stages.spec)

function sessionFiles(roots) {
  const files = new Set()
  for (const root of roots.filter((r) => existsSync(r))) {
    for (const project of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink())) {
      const dir = join(root, project.name)
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) files.add(realpathSync(join(dir, name)))
    }
  }
  return [...files].sort()
}

function readSession(file, seen) {
  const text = readFileSync(file, 'utf8')
  if (!text.includes('macro-loop:')) return null
  const records = []
  for (const line of text.split('\n')) {
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if ((e.type !== 'user' && e.type !== 'assistant') || e.isSidechain || (e.uuid && seen.has(e.uuid))) continue
    seen.add(e.uuid)
    records.push(e)
  }
  if (/^(\/private)?(\/var\/folders|\/tmp)(\/|$)/.test(records.find((e) => e.cwd)?.cwd ?? '')) return null
  if (records.find((e) => e.type === 'user')?.promptSource === 'sdk') return null
  const stages = walk(records)
  const first = records.find((e) => e.timestamp)
  return Object.keys(stages).length ? { date: first?.timestamp.slice(0, 10) ?? '', stages } : null
}

function walk(records) {
  const stages = {}
  const uses = new Map()
  const answersNothing = (e) => !partsOf(e).some((p) => p.type === 'tool_result')
  const decided = records.every(answersNothing) || records.some((e) => e.permissionDecision)
  let stage = null
  let previous = null
  let lastText = ''
  let broken = false
  // The question a turn ended on, kept while notifications wake the run up before the answer.
  let open = null
  let worked = 0

  const enter = (name) => {
    stage = stages[name] ??= blank()
    stage.name = name
    stage.invocations++
    open = null
    if (!decided) stage.unknown.permission = true
  }
  const stop = (cause, minutes) => {
    stage.stops[cause]++
    if (minutes === null) stage.unknown.time = true
    else stage.waits.push(minutes)
  }

  const work = (gap) => {
    addMachine(stage, gap)
    worked += gap ?? 0
  }

  for (const e of records) {
    if (e.isMeta || e.isCompactSummary) continue
    const last = previous
    const gap = minutesBetween(last, e)
    previous = e
    const parts = partsOf(e)
    const text = textOf(e)

    if (e.type === 'assistant') {
      work(gap)
      if (e.isApiErrorMessage) broken = true
      else if (text.trim()) lastText = text
      for (const part of parts.filter((p) => p.type === 'tool_use')) {
        uses.set(part.id, { ...part, record: e })
        const called = part.name === 'Skill' ? stageName(part.input?.skill) : null
        if (!called) continue
        if (stage && (RUNS.includes(stage.name) || (NESTED.includes(called) && stage.name !== OUTSIDE))) continue
        enter(called)
      }
      continue
    }

    const results = parts.filter((p) => p.type === 'tool_result')
    if (results.length) {
      work(gap)
      for (const { tool_use_id: id } of results) {
        const call = uses.get(id)
        if (!stage || !call) continue
        const asked = call.name === 'AskUserQuestion'
        if (!asked && !e.permissionDecision?.source?.startsWith('user_')) continue
        const waited = minutesBetween(call.record, e)
        stop(asked ? (isCommitPush(JSON.stringify(call.input)) ? 'commitPush' : 'question') : 'permission', waited)
        stage.machine -= waited ?? 0
      }
      continue
    }

    if (text.startsWith('[Request interrupted by user')) {
      work(gap)
      broken = true
      open = null
      continue
    }

    const command = /<command-name>\/?macro-loop:([a-z-]+)<\/command-name>/.exec(text)?.[1]
    const kind = inputKind(e, text, command, minutesBetween(open?.record ?? last, e) > MID_RUN)
    if (kind === 'ignored') previous = last
    if (kind === 'machine') {
      if (!open && e.origin?.kind !== 'human' && last?.type === 'assistant' && asks(textOf(last))) open = { record: last, text: textOf(last), worked }
      if (!open) work(gap)
    }
    if (stage && kind === 'unknown') stage.unknown.input = true
    if (stage && kind === 'person') {
      const cause = causeOf({ broken, lastText: open?.text ?? lastText, text })
      const waited = open ? Math.max(0, minutesBetween(open.record, e) - (worked - open.worked)) : gap
      open = null
      // A request the stage did not ask for ends it. A macro-loop command starts the next one
      // below, so the wait for it stays with the stage that finished.
      const unasked = cause === 'other' || cause === 'nextCommand'
      if (unasked && !STAGES.includes(command) && stage.name !== OUTSIDE) enter(OUTSIDE)
      stop(cause, waited)
      lastText = ''
      broken = false
    }
    if (command && STAGES.includes(command)) enter(command)
  }
  for (const s of Object.values(stages)) s.machine = Math.max(0, s.machine)
  return stages
}

// A queued input is delivered as soon as the run can take it, so one that arrives well after
// the record before it was waited for like any other.
function inputKind(e, text, command, idle) {
  if (e.origin?.kind === 'human') return e.promptSource === 'queued' && !idle ? 'machine' : 'person'
  if (e.origin?.kind || ['system', 'sdk'].includes(e.promptSource)) return 'machine'
  if (/^\s*<command-message>/.test(text)) return 'person'
  if (!command && /^\s*<(command-name|local-command|system-reminder)/.test(text)) return 'ignored'
  return 'unknown'
}

const tailOf = (text) => text.slice(-600)
const asks = (text) => /[?？](\s|\*|\)|$)|❓|➡️/.test(tailOf(text))
const partsOf = (e) => (Array.isArray(e.message?.content) ? e.message.content : [])
const textOf = (e) => (typeof e.message?.content === 'string' ? e.message.content : partsOf(e).map((p) => p.text ?? '').join('\n'))

function causeOf({ broken, lastText, text }) {
  if (broken) return 'error'
  if (asks(lastText)) return isCommitPush(tailOf(lastText)) ? 'commitPush' : 'question'
  return /<command-name>|^\s*\//.test(text) ? 'nextCommand' : 'other'
}

const isCommitPush = (text) => /커밋|푸시|\b(commit|push)\b/i.test(text)

const stageName = (skill) => {
  const name = /^macro-loop:(.+)$/.exec(skill ?? '')?.[1]
  return STAGES.includes(name) ? name : null
}

function minutesBetween(a, b) {
  const ms = Date.parse(b?.timestamp) - Date.parse(a?.timestamp)
  return a && Number.isFinite(ms) ? Math.max(0, ms / 60000) : null
}

function addMachine(stage, gap) {
  if (!stage) return
  if (gap === null) stage.unknown.time = true
  else stage.machine += gap
}

const blank = () => ({ invocations: 0, machine: 0, waits: [], stops: Object.fromEntries(CAUSES.map((c) => [c, 0])), unknown: {} })

const merge = (parts) =>
  parts.reduce((all, p) => {
    all.invocations += p.invocations
    all.machine += p.machine
    all.waits.push(...p.waits)
    for (const c of CAUSES) all.stops[c] += p.stops[c]
    Object.assign(all.unknown, p.unknown)
    return all
  }, blank())

const sum = (list, of) => list.reduce((n, item) => n + of(item), 0)
const round = (n) => Math.round(n * 10) / 10

// A session that cannot tell a value is left out of it and counted in `cannotTell`.
function total(parts) {
  const timed = parts.filter((p) => !p.unknown.time && !p.unknown.permission)
  const known = timed.filter((p) => !p.unknown.input)
  const counted = parts.filter((p) => !p.unknown.input)
  const prompted = counted.filter((p) => !p.unknown.permission)
  const value = (from, of) => (from.length ? of(from) : 'cannot tell')
  const waits = (keep) => value(known, (list) => round(sum(list, (p) => sum(p.waits.filter(keep), (w) => w))))
  const stops = (list) => {
    const by = Object.fromEntries(CAUSES.map((c) => [c, sum(list, (p) => p.stops[c])]))
    by.permission = value(prompted, (from) => sum(from, (p) => p.stops.permission))
    const all = value(prompted, (from) => sum(from, (p) => sum(CAUSES, (c) => p.stops[c])))
    return { total: all, ...by }
  }
  return {
    sessions: parts.length,
    invocations: sum(parts, (p) => p.invocations),
    machineMin: value(timed, (list) => round(sum(list, (p) => p.machine))),
    waitMin: waits((w) => w <= AWAY),
    waitMinAt: Object.fromEntries(OTHER_AWAY.map((limit) => [limit, waits((w) => w <= limit)])),
    awayMin: waits((w) => w > AWAY),
    stops: value(counted, stops),
    cannotTell: { time: parts.length - timed.length, waits: parts.length - known.length, stops: parts.length - counted.length, permission: counted.length - prompted.length },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { projects: { type: 'string', multiple: true }, since: { type: 'string' } } })
  const home = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  console.log(JSON.stringify(measure(values.projects ?? [join(home, 'projects')], { since: values.since }), null, 2))
}
