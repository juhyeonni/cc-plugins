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
    cannotTell: { date: sessions.filter((s) => !s.date).length },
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
  const { records, broken } = parse(text, seen)
  const side = [records.filter((e) => e.isSidechain)]
  const main = records.filter((e) => !e.isSidechain)
  const subagents = join(file.replace(/\.jsonl$/, ''), 'subagents')
  let unread = broken
  if (existsSync(subagents)) {
    for (const name of readdirSync(subagents, { recursive: true }).filter((f) => /(^|\/)agent-[^/]*\.jsonl$/.test(f)).sort()) {
      const sub = parse(readFileSync(join(subagents, name), 'utf8'), seen)
      side.push(sub.records)
      unread ||= sub.broken
    }
  }
  if (/^(\/private)?(\/var\/folders|\/tmp)(\/|$)/.test(main.find((e) => e.cwd)?.cwd ?? '')) return null
  if (main.find((e) => e.type === 'user')?.promptSource === 'sdk') return null
  const stages = walk(main, side)
  if (unread) for (const stage of Object.values(stages)) Object.assign(stage.unknown, { time: true, input: true, permission: true })
  const first = main.find((e) => e.timestamp)
  return Object.keys(stages).length ? { date: first?.timestamp.slice(0, 10) ?? '', stages } : null
}

function parse(text, seen) {
  const records = []
  let broken = false
  for (const line of text.split('\n').filter((l) => l.trim())) {
    let e
    try {
      e = JSON.parse(line)
    } catch {
      broken = true
      continue
    }
    if ((e.type !== 'user' && e.type !== 'assistant') || (e.uuid && seen.has(e.uuid))) continue
    seen.add(e.uuid)
    records.push(e)
  }
  return { records, broken }
}

// Calls a person allowed or rejected inside a subagent, where no other input reaches a person.
function decisions(records) {
  const uses = new Map()
  const found = []
  for (const e of records) {
    for (const part of partsOf(e)) {
      if (part.type === 'tool_use') uses.set(part.id, e)
      const call = part.type === 'tool_result' && uses.get(part.tool_use_id)
      if (call && byPerson(e)) found.push({ at: Date.parse(call.timestamp), waited: minutesBetween(call, e) })
    }
  }
  return found
}

function walk(records, side) {
  const stages = {}
  const uses = new Map()
  const answersNothing = (e) => !partsOf(e).some((p) => p.type === 'tool_result')
  const all = [records, ...side].flat()
  const decided = all.every(answersNothing) || all.some((e) => e.permissionDecision)
  const entered = []
  let stage = null
  let previous = null
  let lastText = ''
  let broken = false
  // Where the run handed over to the person, kept while notifications wake it up before the answer.
  let open = null
  let worked = 0

  const enter = (name, at) => {
    stage = stages[name] ??= blank()
    stage.name = name
    stage.invocations++
    open = null
    entered.push({ at: Date.parse(at), stage })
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
        enter(called, e.timestamp)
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
        if (!asked && !byPerson(e)) continue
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
    const idle = minutesBetween(open?.record ?? last, e)
    const kind = inputKind(e, text, command, idle)
    if (kind === 'ignored') previous = last
    if (kind === 'machine') {
      if (!open && e.origin?.kind !== 'human' && last && handsOver(last, broken)) open = { record: last, text: textOf(last), worked }
      if (!open) work(gap)
    }
    if (stage && kind === 'unknown') stage.unknown.input = true
    if (stage && kind === 'person') {
      const cause = causeOf({ broken, lastText: open?.text ?? lastText, text })
      const since = open ? minutesBetween(open.record, e) : gap
      const waited = open && since !== null ? Math.max(0, since - (worked - open.worked)) : since
      open = null
      // A request the stage did not ask for ends it. A macro-loop command starts the next one
      // below, so the wait for it stays with the stage that finished.
      const unasked = cause === 'other' || cause === 'nextCommand'
      if (unasked && !STAGES.includes(command) && stage.name !== OUTSIDE) enter(OUTSIDE, e.timestamp)
      stop(cause, waited)
      lastText = ''
      broken = false
    }
    if (command && STAGES.includes(command)) enter(command, e.timestamp)
  }
  // The run waited for the subagent meanwhile, so the wait comes out of its machine time.
  const inSubagents = side.flatMap(decisions)
  // Without a time, a decision or a stage's start cannot be matched to each other.
  if (inSubagents.length && [...inSubagents, ...entered].some(({ at }) => Number.isNaN(at))) {
    for (const s of Object.values(stages)) Object.assign(s.unknown, { time: true, permission: true })
  }
  for (const { at, waited } of inSubagents) {
    stage = entered.findLast((entry) => entry.at <= at)?.stage
    if (!stage) continue
    stop('permission', waited)
    stage.machine -= waited ?? 0
  }
  for (const s of Object.values(stages)) s.machine = Math.max(0, s.machine)
  return stages
}

// A queued input is delivered as soon as the run can take it, so one that arrives well after
// the record before it was waited for like any other.
function inputKind(e, text, command, idle) {
  if (e.origin?.kind === 'human') {
    if (e.promptSource !== 'queued') return 'person'
    if (idle === null) return 'unknown'
    return idle > MID_RUN ? 'person' : 'machine'
  }
  if (e.origin?.kind || ['system', 'sdk'].includes(e.promptSource)) return 'machine'
  if (/^\s*<command-message>/.test(text)) return 'person'
  if (!command && /^\s*<(command-name|local-command|system-reminder)/.test(text)) return 'ignored'
  return 'unknown'
}

const byPerson = (e) => Boolean(e.permissionDecision?.source?.startsWith('user_'))
const tailOf = (text) => text.slice(-600)
const asks = (text) => /[?？](\s|\*|\)|$)|❓|➡️/.test(tailOf(text))
// A turn that ended any other way may be waiting for a subagent, which is machine time (D10).
function handsOver(last, broken) {
  const text = textOf(last)
  if (broken && (last.isApiErrorMessage || text.startsWith('[Request interrupted by user'))) return true
  return last.type === 'assistant' && (asks(text) || /\/macro-loop:[a-z-]+/.test(tailOf(text)))
}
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
  // Which side a gap counts for depends on knowing who sent each input.
  const timed = parts.filter((p) => !p.unknown.time && !p.unknown.permission && !p.unknown.input)
  const counted = parts.filter((p) => !p.unknown.input)
  const prompted = counted.filter((p) => !p.unknown.permission)
  const value = (from, of) => (from.length ? of(from) : 'cannot tell')
  const waits = (keep) => value(timed, (list) => round(sum(list, (p) => sum(p.waits.filter(keep), (w) => w))))
  const stops = (list) => {
    // The causes count the same sessions as the total, so that they add up to it.
    const same = prompted.length ? prompted : list
    const by = Object.fromEntries(CAUSES.map((c) => [c, sum(same, (p) => p.stops[c])]))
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
    cannotTell: { time: parts.length - timed.length, waits: parts.length - timed.length, stops: parts.length - counted.length, permission: counted.length - prompted.length },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { projects: { type: 'string', multiple: true }, since: { type: 'string' } } })
  const home = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  console.log(JSON.stringify(measure(values.projects ?? [join(home, 'projects')], { since: values.since }), null, 2))
}
