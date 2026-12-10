#!/usr/bin/env node
// How autonomous a goal run was (#231), counted from the session's transcript, never by the model.
//
//   node counts.mjs --issue <tracking> --out <file>
//
// Writes this session's counts comment to <file> and prints one JSON object: `comment`, the id of
// this session's earlier counts comment or null, `children`, each child's `Intervened` over every
// session, and `line`, the summary's Autonomy line. On any failure it prints nothing and exits
// non-zero.
//
// goal marks what a transcript alone cannot tell, each on a line of its own:
//   Macro-loop round: <name>   the message that waits for the person is part of the run's rounds
//   Macro-loop work: #<n> ...  the work from here on is for these children, or `shared` by all
// An intervention during one child's work marks it `yes`; during shared or unmarked work, it marks
// each of those children `cannot tell`.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isMain } from './is-main.mjs'
import { api, comments, countsOf, recordsOf, trustContext } from './trust.mjs'

const UNKNOWN = 'cannot tell'
export const ROUNDS = ['interview', 'child list', 'questions', 'merge', 'stop']
const ROUND = new RegExp(`^[>\\s*_\`]*Macro-loop round: (?:${ROUNDS.join('|')})[*_\`.\\s]*$`, 'm')
const WORK = /^[>\s*_`]*Macro-loop work: (shared|#\d+(?:[ ,]+#\d+)*)[*_`.\s]*$/gm

export const sessionKey = (id) => (id ? createHash('sha256').update(id).digest('hex').slice(0, 12) : 'unknown')

const partsOf = (e) => (Array.isArray(e.message?.content) ? e.message.content : [])
const textOf = (e) => (typeof e.message?.content === 'string' ? e.message.content : partsOf(e).map((p) => p.text ?? '').join('\n'))
const byPerson = (e) => Boolean(e.permissionDecision?.source?.startsWith('user'))
const isResult = (e) => partsOf(e).some((p) => p.type === 'tool_result')
const asks = (text) => text.trim().split('\n').slice(-3).some((l) => /[?？](\s|\*|_|`|\)|$)/.test(l))
const isGoal = (text) => /^\s*<command-(message|name)>/.test(text) && /<command-name>\/?macro-loop:goal<\/command-name>/.test(text)

function senderOf(e) {
  if (e.origin?.kind === 'human') return 'person'
  if (e.origin?.kind || e.promptSource === 'system') return 'machine'
  const text = textOf(e)
  if (/^\s*<command-message>/.test(text)) return 'person'
  return /^\s*(<(command-name|local-command|system-reminder|bash-|task-notification)|\[Request interrupted)/.test(text) ? 'machine' : 'unknown'
}

// A message typed while the run was working is delivered as an attachment, not a user record.
const isQueued = (e) => e.type === 'attachment' && e.attachment?.type === 'queued_command' && e.attachment.commandMode === 'prompt' && e.attachment.origin?.kind === 'human'

function walk(records) {
  const state = { round: false, work: null, pending: null }
  const found = { messages: 0, questions: 0, marked: false, unknownInput: false, interventions: [], timeline: [] }
  const uses = new Map()
  const intervene = (round, work) => {
    if (!round) found.interventions.push({ work })
  }
  const mark = (text) => {
    const work = [...text.matchAll(WORK)].at(-1)?.[1]
    if (work) Object.assign(state, { round: false, work: work === 'shared' ? null : work.match(/\d+/g).map(Number) })
    if (!ROUND.test(text)) return
    Object.assign(state, { round: true, work: null })
    found.marked = true
  }
  // A turn that ended with a question asked it; one followed by a tool call did not wait.
  const endTurn = () => {
    const { pending } = state
    state.pending = null
    if (!pending || pending.round || !asks(pending.text)) return
    found.questions++
    intervene(false, pending.work)
  }
  const message = (isInvocation) => {
    endTurn()
    found.messages++
    if (!isInvocation) intervene(state.round, state.work)
    state.round = false
  }

  const fromAgent = (e) => {
    for (const part of partsOf(e)) {
      if (part.type === 'text' && part.text.trim()) {
        mark(part.text)
        state.pending = { text: part.text, round: state.round, work: state.work }
      }
      if (part.type !== 'tool_use') continue
      state.pending = null
      uses.set(part.id, part.name)
      if (part.name !== 'AskUserQuestion') continue
      for (const q of part.input?.questions ?? []) mark(String(q.question ?? ''))
      if (state.round) continue
      found.questions++
      intervene(false, state.work)
    }
  }
  const fromTool = (e) => {
    for (const part of partsOf(e).filter((p) => p.type === 'tool_result')) {
      if (uses.get(part.tool_use_id) !== 'AskUserQuestion') {
        if (byPerson(e)) intervene(state.round, state.work)
      } else if (!part.is_error) message(false)
    }
  }
  const fromInput = (e) => {
    const sender = senderOf(e)
    if (sender === 'person') return message(isGoal(textOf(e)))
    endTurn()
    if (sender === 'unknown') found.unknownInput = true
  }

  for (const e of records) {
    if (isQueued(e)) message(false)
    else if (e.isMeta || e.isCompactSummary) continue
    else if (e.type === 'assistant') fromAgent(e)
    else if (e.type === 'user') (isResult(e) ? fromTool : fromInput)(e)
    if (e.timestamp) found.timeline.push({ at: Date.parse(e.timestamp), round: state.round, work: state.work })
  }
  endTurn()
  return found
}

const unreadable = (children) => ({
  messages: UNKNOWN,
  questions: UNKNOWN,
  minutes: UNKNOWN,
  children: Object.fromEntries(children.map((n) => [n, UNKNOWN])),
})

// `main` holds the session's transcript records, `side` its subagents'.
export function analyze(main, side, children) {
  const start = main.findIndex((e) => e.type === 'user' && !e.isMeta && !isResult(e) && isGoal(textOf(e)))
  if (start < 0) return unreadable(children)
  const run = main.slice(start).filter((e) => !e.isSidechain)
  const found = walk(run)
  const began = Date.parse(run[0].timestamp)
  const ended = Date.parse(run.findLast((e) => e.timestamp)?.timestamp)

  // A person's only way into a subagent is a permission prompt.
  const inSide = [...main.filter((e) => e.isSidechain), ...side].filter((e) => !(Date.parse(e.timestamp) < began))
  let untimed = false
  for (const e of inSide.filter((r) => isResult(r) && byPerson(r))) {
    const at = Date.parse(e.timestamp)
    const when = found.timeline.findLast((t) => t.at <= at)
    if (!when) untimed = true
    else if (!when.round) found.interventions.push({ work: when.work })
  }
  const noPermissionData = [...run, ...inSide].some(isResult) && ![...main, ...side].some((e) => e.permissionDecision)

  const unsure = found.unknownInput || noPermissionData || untimed
  const values = Object.fromEntries(children.map((n) => [n, unsure ? UNKNOWN : 'no']))
  for (const { work } of found.interventions) {
    if (work?.length === 1 && work[0] in values) values[work[0]] = 'yes'
    else for (const n of work ?? children) if (n in values && values[n] !== 'yes') values[n] = UNKNOWN
  }
  if (!found.marked) for (const n of children) values[n] = UNKNOWN
  return {
    messages: found.unknownInput ? UNKNOWN : found.messages,
    questions: found.marked ? found.questions : UNKNOWN,
    minutes: Number.isFinite(ended - began) ? Math.round((ended - began) / 60000) : UNKNOWN,
    children: values,
  }
}

function parseLines(path) {
  return readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
}

// A transcript sits under `projects`, in the folder of one of the session's working directories.
function readSession(id, configDir) {
  const root = join(configDir, 'projects')
  const dirs = readdirSync(root).filter((d) => existsSync(join(root, d, `${id}.jsonl`)))
  if (dirs.length !== 1) throw new Error('no single transcript')
  const seen = new Set()
  const fresh = (e) => !e.uuid || (!seen.has(e.uuid) && Boolean(seen.add(e.uuid)))
  const main = parseLines(join(root, dirs[0], `${id}.jsonl`)).filter(fresh)
  const sub = join(root, dirs[0], id, 'subagents')
  const files = existsSync(sub) ? readdirSync(sub, { recursive: true }).filter((f) => /(^|[\\/])agent-[^\\/]*\.jsonl$/.test(f)) : []
  return { main, side: files.sort().flatMap((f) => parseLines(join(sub, f))).filter(fresh) }
}

export function sessionCounts(id, configDir, children) {
  if (!id) return unreadable(children)
  let session
  try {
    session = readSession(id, configDir)
  } catch {
    return unreadable(children)
  }
  return analyze(session.main, session.side, children)
}

export function commentBody(key, { messages, questions, minutes, children }) {
  const each = Object.entries(children).map(([n, v]) => `#${n} ${v}`)
  return [`<!-- macro-loop:counts session=${key} -->`, `Human messages: ${messages}`, `Agent questions: ${questions}`, `Minutes: ${minutes}`, `Intervened: ${each.join('; ')}`, ''].join('\n')
}

export function parseCounts(body) {
  const field = (name) => new RegExp(`^${name}:[ \\t]*(.*?)\\s*$`, 'm').exec(body)?.[1]
  const number = (name) => (/^\d+$/.test(field(name) ?? '') ? Number(field(name)) : UNKNOWN)
  const each = field('Intervened')
  const children =
    each === undefined ? null : Object.fromEntries([...each.matchAll(/#(\d+) (yes|no|cannot tell)(?=;|$)/g)].map((m) => [m[1], m[2]]))
  return { messages: number('Human messages'), questions: number('Agent questions'), minutes: number('Minutes'), children }
}

// One entry per session. An unknown part makes its sum unknown; a child keeps `yes` over
// `cannot tell` over `no`, and one no session speaks of is `cannot tell`.
export function combine(sessions, children) {
  const total = (key) => (sessions.length && sessions.every((s) => typeof s[key] === 'number') ? sessions.reduce((n, s) => n + s[key], 0) : UNKNOWN)
  const value = (n) => {
    const all = sessions.map((s) => (s.children ? s.children[n] : UNKNOWN)).filter(Boolean)
    return ['yes', UNKNOWN, 'no'].find((v) => all.includes(v)) ?? UNKNOWN
  }
  return {
    messages: total('messages'),
    questions: total('questions'),
    minutes: total('minutes'),
    children: Object.fromEntries(children.map((n) => [n, value(n)])),
  }
}

export function autonomyLine({ messages, questions, minutes, children }, passed) {
  const all = Object.entries(children)
  const score = all.filter(([n, v]) => v === 'no' && passed.includes(Number(n))).length
  const unsure = all.filter(([, v]) => v === UNKNOWN).length
  const of = all.length ? `${score}/${all.length} children (${unsure} cannot tell)` : `${UNKNOWN} children`
  return `Autonomy: ${of} · human messages: ${messages} · agent questions: ${questions} · minutes: ${minutes} · manual edits: ${UNKNOWN}`
}

export const childrenOf = (body) => [...new Set([...String(body ?? '').matchAll(/^\s*[-*] \[[ xX]\] #(\d+)\b/gm)].map((m) => Number(m[1])))]

function run(argv) {
  const { values } = parseArgs({ args: argv, options: { issue: { type: 'string' }, out: { type: 'string' } } })
  if (!/^\d+$/.test(values.issue ?? '') || !values.out) throw new Error('usage: counts.mjs --issue <n> --out <file>')
  const { trusted } = trustContext()
  const children = childrenOf(api([`repos/{owner}/{repo}/issues/${values.issue}`]).body)
  const all = comments(values.issue)
  const bodyOf = (id) => all.find((c) => c.id === id).body

  const id = process.env.CLAUDE_CODE_SESSION_ID
  const key = sessionKey(id)
  const own = sessionCounts(id, process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), children)
  const { counts } = countsOf(all, trusted)
  const others = counts.filter((c) => c.session !== key).map((c) => parseCounts(bodyOf(c.comment)))
  const total = combine([...others, own], children)
  const passed = recordsOf(all, trusted)
    .records.filter((r) => /^Verdict:[ \t]*PASS\b/m.test(bodyOf(r.comment)))
    .map((r) => r.child)

  writeFileSync(values.out, commentBody(key, own))
  return { comment: counts.find((c) => c.session === key)?.comment ?? null, children: total.children, line: autonomyLine(total, passed) }
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(run(process.argv.slice(2)))}\n`)
  } catch (e) {
    process.stderr.write(`counts.mjs: ${e.message}\n`)
    process.exitCode = 1
  }
}
