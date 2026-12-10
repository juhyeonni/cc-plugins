import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { measure } from './waits.mjs'

let uuid = 0
const at = (min) => new Date(Date.UTC(2026, 11, 1, 0, 0, 0) + min * 60000).toISOString()
const record = (type, min, extra) => ({ type, uuid: `u${++uuid}`, timestamp: at(min), cwd: '/Users/someone/secret-project', ...extra })
const typed = (min, text, extra) => record('user', min, { origin: { kind: 'human' }, promptSource: 'typed', message: { content: text }, ...extra })
const command = (min, name) => typed(min, `<command-message>macro-loop:${name}</command-message>\n<command-name>/macro-loop:${name}</command-name>`)
const notice = (min) => record('user', min, { origin: { kind: 'task-notification' }, promptSource: 'system', message: { content: '<task-notification>done</task-notification>' } })
const say = (min, text) => record('assistant', min, { message: { content: [{ type: 'text', text }] } })
const use = (min, id, name, input = {}) => record('assistant', min, { message: { content: [{ type: 'tool_use', id, name, input }] } })
const skill = (min, name) => use(min, `s${++uuid}`, 'Skill', { skill: `macro-loop:${name}` })
const result = (min, id, source = 'config') =>
  record('user', min, { permissionDecision: source && { decision: 'accept', source }, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })

function projects(...sessions) {
  const root = mkdtempSync(join(tmpdir(), 'waits-'))
  mkdirSync(join(root, '-Users-someone-secret-project'))
  sessions.forEach((lines, i) => writeFileSync(join(root, '-Users-someone-secret-project', `session-${i}.jsonl`), lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')))
  return root
}
const run = (sessions, options) => measure([projects(...sessions)], { since: '2026-11-27', ...options })

test('#380 AC1: one row per stage, run stages under the run, and a total for full sessions', () => {
  const out = run([
    [command(0, 'grilling'), skill(1, 'research'), say(2, 'ok'), command(3, 'implement'), skill(4, 'verify'), say(5, 'ok')],
    [command(0, 'goal'), skill(1, 'spec'), say(2, 'ok'), skill(3, 'implement'), say(4, 'ok')],
    [command(0, 'research'), say(1, 'ok')],
  ])
  assert.deepEqual(Object.keys(out.stages).sort(), ['goal', 'grilling', 'implement', 'research', 'verify'])
  assert.equal(out.stages.grilling.machineMin, 3 - 1)
  assert.equal(out.stages.goal.machineMin, 4)
  assert.equal(out.full.sessions, 1)
})

test('#380 AC1: a request the stage did not ask for ends it', () => {
  const out = run([[command(0, 'status'), say(1, 'Nothing to do.'), typed(3, 'merge it'), say(10, 'merged'), command(12, 'verify'), say(13, 'ok')]])
  assert.deepEqual([out.stages.status.machineMin, out.stages.status.stops.total], [1, 0])
  assert.deepEqual([out.stages.outside.machineMin, out.stages.outside.waitMin, out.stages.outside.stops.total], [7, 4, 2])
  const next = run([[command(0, 'spec'), say(1, 'Done.'), command(3, 'implement'), say(4, 'ok')]])
  assert.deepEqual([next.stages.spec.stops.nextCommand, next.stages.outside], [1, undefined])
})

test('#380 AC2: machine and human wait time; a subagent notification ends no wait and is no stop', () => {
  const out = run([[command(0, 'verify'), say(2, 'started a subagent'), notice(12), say(13, 'Go on?'), typed(17, 'yes')]])
  assert.equal(out.stages.verify.machineMin, 13)
  assert.equal(out.stages.verify.waitMin, 4)
  assert.equal(out.stages.verify.stops.total, 1)
})

test('#380 AC2: input queued while the run goes on is no stop', () => {
  const out = run([[command(0, 'verify'), say(2, 'working'), typed(3, 'also this', { promptSource: 'queued' }), say(4, 'done')]])
  assert.equal(out.stages.verify.stops.total, 0)
  assert.equal(out.stages.verify.machineMin, 4)
})

test('#380 AC2: input queued long after the turn ended was waited for', () => {
  const row = run([[command(0, 'verify'), say(2, 'Go on?'), typed(12, 'yes', { promptSource: 'queued' })]]).stages.verify
  assert.deepEqual([row.stops.total, row.waitMin, row.machineMin], [1, 10, 2])
})

test('#380 AC2: a wait is timed from the question, past a notification', () => {
  const row = run([[command(0, 'verify'), say(1, 'Go on?'), notice(11), typed(21, 'yes')]]).stages.verify
  assert.deepEqual([row.machineMin, row.waitMin, row.awayMin, row.stops.question], [1, 0, 20, 1])
})

test('#380 AC2: work done on a notification is machine time, and the question stays open', () => {
  const out = run([[command(0, 'verify'), say(1, 'Go on?'), notice(11), say(12, 'noted'), typed(21, 'yes')]])
  const row = out.stages.verify
  assert.deepEqual([row.machineMin, row.awayMin, row.stops.question, out.stages.outside], [2, 19, 1, undefined])
})

test('#380 AC2: input queued after an open question is a stop', () => {
  const row = run([[command(0, 'verify'), say(1, 'Go on?'), notice(11), typed(11.5, 'yes', { promptSource: 'queued' })]]).stages.verify
  assert.deepEqual([row.stops.question, row.waitMin], [1, 10.5])
})

test('#380 AC2: a local command record does not cut a wait short', () => {
  const local = record('user', 11, { message: { content: '<local-command-stdout>ok</local-command-stdout>' } })
  const row = run([[command(0, 'verify'), say(1, 'Go on?'), local, typed(21, 'yes')]]).stages.verify
  assert.deepEqual([row.machineMin, row.awayMin], [1, 20])
})

test('#380 AC2: a wait runs past a notification after an error, an interrupt or a named next command', () => {
  const failed = record('assistant', 1, { isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'API Error' }] } })
  const interrupt = record('user', 1, { message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
  for (const ending of [failed, interrupt, say(1, 'Done. Next: /macro-loop:implement')]) {
    const row = run([[command(0, 'verify'), ending, notice(11), command(21, 'verify')]]).stages.verify
    assert.deepEqual([row.machineMin, row.awayMin], [1, 20])
  }
})

test('#380 AC3: stops are split into the six causes', () => {
  const out = run([
    [
      command(0, 'implement'),
      say(1, 'Which one do you want?'),
      typed(2, 'a'),
      say(3, '커밋할까요?'),
      typed(4, 'y'),
      use(5, 't1', 'Bash'),
      result(6, 't1', 'user_temporary'),
      record('user', 7, { message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }),
      typed(8, 'stop that'),
      say(9, 'Done.'),
      command(10, 'verify'),
      say(11, 'Done.'),
      typed(12, 'ok'),
    ],
  ])
  assert.deepEqual(out.stages.implement.stops, { total: 5, question: 1, commitPush: 1, permission: 1, error: 1, nextCommand: 1, other: 0 })
  assert.equal(out.stages.outside.stops.other, 1)
})

test('#380 AC3: AskUserQuestion is a skill question and its wait is not machine time', () => {
  const out = run([[command(0, 'grilling'), use(1, 'q', 'AskUserQuestion'), result(6, 'q'), say(7, 'ok')]])
  assert.equal(out.stages.grilling.stops.question, 1)
  assert.equal(out.stages.grilling.waitMin, 5)
  assert.equal(out.stages.grilling.machineMin, 2)
})

test('#380 AC4: a call a person decided is one permission stop with its wait, a configured one is not', () => {
  const out = run([[command(0, 'implement'), use(1, 'a', 'Bash'), result(4, 'a', 'user_permanent'), use(5, 'b', 'Bash'), result(6, 'b', 'config')]])
  assert.equal(out.stages.implement.stops.permission, 1)
  assert.equal(out.stages.implement.waitMin, 3)
  assert.equal(out.stages.implement.machineMin, 3)
})

test('#380 AC3: the total and the causes count the same sessions', () => {
  const asked = [command(0, 'spec'), say(1, 'Ok?'), typed(2, 'yes')]
  const unknown = [...asked.map((l) => ({ ...l, uuid: `n${l.uuid}` })), use(3, 'a', 'Bash'), result(4, 'a', null)]
  const { stops, cannotTell } = run([asked, unknown]).stages.spec
  assert.deepEqual([stops.total, stops.question, cannotTell.permission], [1, 1, 1])
})

test('#380 AC4: a call decided inside a subagent is a permission stop of the running stage', () => {
  const side = (l) => ({ ...l, isSidechain: true })
  const root = projects([command(0, 'verify'), say(10, 'ok')])
  const dir = join(root, '-Users-someone-secret-project', 'session-0', 'subagents', 'workflows', 'wf_1')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'agent-a.jsonl'), [use(2, 'sub', 'Bash'), result(5, 'sub', 'user_temporary')].map((l) => JSON.stringify(side(l))).join('\n'))
  const row = measure([root], { since: '2026-11-27' }).stages.verify
  assert.deepEqual([row.stops.permission, row.stops.total, row.waitMin, row.machineMin], [1, 1, 3, 7])
})

test('#380 AC4: a call decided in a sidechain record of the session file counts too', () => {
  const side = [use(2, 'side', 'Bash'), result(5, 'side', 'user_permanent')].map((l) => ({ ...l, isSidechain: true }))
  const row = run([[command(0, 'verify'), ...side, say(10, 'ok')]]).stages.verify
  assert.deepEqual([row.stops.permission, row.machineMin], [1, 7])
})

test('#380 AC5: long waits are away time, with totals at 5 and 30 minutes', () => {
  const out = run([[command(0, 'spec'), say(0, 'A?'), typed(3, 'a'), say(3, 'B?'), typed(13, 'b'), say(13, 'C?'), typed(33, 'c'), say(33, 'D?'), typed(73, 'd')]])
  const row = out.stages.spec
  assert.equal(row.waitMin, 13)
  assert.equal(row.awayMin, 60)
  assert.equal(row.stops.total, 4)
  assert.deepEqual(row.waitMinAt, { 5: 3, 30: 33 })
})

test('#380 AC6: a value whose field is missing is cannot tell', () => {
  const noOrigin = run([[command(0, 'spec'), say(1, 'Ok?'), record('user', 3, { message: { content: 'yes' } })]]).stages.spec
  assert.equal(noOrigin.waitMin, 'cannot tell')
  assert.equal(noOrigin.stops, 'cannot tell')
  assert.equal(noOrigin.machineMin, 'cannot tell')
  const noDecision = run([[command(0, 'spec'), use(1, 'a', 'Bash'), result(9, 'a', null), say(9, 'Ok?'), typed(10, 'yes')]]).stages.spec
  const { machineMin, waitMin, awayMin, waitMinAt, stops } = noDecision
  assert.deepEqual([machineMin, waitMin, awayMin, waitMinAt[5]], Array(4).fill('cannot tell'))
  assert.deepEqual([stops.total, stops.permission, stops.question], ['cannot tell', 'cannot tell', 1])
})

test('#380 AC6: a compaction summary is no input, and a typed command needs no origin', () => {
  const summary = record('user', 2, { isCompactSummary: true, message: { content: 'This session is being continued' } })
  const bare = record('user', 5, { message: { content: '<command-message>macro-loop:verify</command-message>\n<command-name>/macro-loop:verify</command-name>' } })
  const row = run([[command(0, 'spec'), say(1, 'ok'), summary, say(3, 'ok'), bare]]).stages.spec
  assert.deepEqual([row.stops.total, row.waitMin, row.machineMin], [1, 2, 3])
})

test('#380 AC6: a transcript line that cannot be read leaves its session uncounted', () => {
  const row = run([[command(0, 'spec'), say(1, 'ok'), '{"type":"user","mess']]).stages.spec
  assert.deepEqual([row.invocations, row.machineMin, row.waitMin, row.stops], [1, 'cannot tell', 'cannot tell', 'cannot tell'])
})

test('#380 AC6: an input with no timestamp makes the times cannot tell', () => {
  for (const extra of [{}, { promptSource: 'queued' }]) {
    const { timestamp, ...answer } = typed(5, 'yes', extra)
    const row = run([[command(0, 'spec'), say(1, 'Go on?'), notice(3), answer]]).stages.spec
    assert.deepEqual([row.machineMin, row.waitMin, row.awayMin], Array(3).fill('cannot tell'))
  }
})

test('#380 AC6: a subagent decision with no timestamp is cannot tell, not left out', () => {
  const [call, answer] = [use(2, 'sub', 'Bash'), result(5, 'sub', 'user_temporary')]
  delete call.timestamp
  const row = run([[command(0, 'verify'), { ...call, isSidechain: true }, { ...answer, isSidechain: true }, say(10, 'ok')]]).stages.verify
  assert.deepEqual([row.stops.permission, row.stops.total, row.waitMin], Array(3).fill('cannot tell'))
})

test('#380 AC6: a session with no date is counted as cannot tell', () => {
  const undated = [command(0, 'spec'), say(1, 'ok')].map(({ timestamp, ...l }) => l)
  assert.equal(run([undated]).cannotTell.date, 1)
})

test('#380 AC7: only sessions from the date on, except for a stage under 10 invocations', () => {
  const old = (lines) => lines.map((l) => ({ ...l, timestamp: l.timestamp.replace('2026-12-01', '2026-11-10') }))
  const sessions = [...Array.from({ length: 10 }, () => [command(0, 'verify'), say(1, 'ok')]), old([command(0, 'verify'), say(1, 'ok')]), old([command(0, 'triage'), say(1, 'ok')])]
  const out = run(sessions)
  assert.deepEqual([out.stages.verify.invocations, out.stages.verify.allDates], [10, false])
  assert.deepEqual([out.stages.triage.invocations, out.stages.triage.allDates], [1, true])
})

test('#380 AC8: aggregates only, and temporary directory sessions are left out', () => {
  const inTmp = (cwd) => [command(0, 'quick'), say(1, 'ok')].map((l) => ({ ...l, cwd }))
  const out = run([[command(0, 'spec'), say(1, 'secret words')], inTmp('/private/var/folders/x/T/repo'), inTmp('/tmp/repo'), inTmp('/tmp'), inTmp('/private/tmp')])
  assert.deepEqual(Object.keys(out.stages), ['spec'])
  const moved = [command(0, 'spec'), { ...say(1, 'ok'), cwd: '/tmp/scratch' }]
  assert.equal(run([moved]).stages.spec.invocations, 1)
  assert.doesNotMatch(JSON.stringify(out), /secret|someone|session-|waits-/)
})
