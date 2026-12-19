import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MOD = join(ROOT, 'plugins/macro-loop/hooks/band.mjs')
const { SKILLS, STAGES, TRACK, COLUMNS, MAX_ROWS, GAP, initial, reduce, rows, layout, render, lines, track, bar, elapsed, clean, signature, repoOf } =
  await import(pathToFileURL(MOD).href)

const MIN = 60_000
const WIDE = 200

// Event builders, shaped as the glue sends them.
const skill = (name, at = 0) => ({ type: 'skill', skill: `macro-loop:${name}`, at })
const stage = (issue, s, at = 0, why = '') => ({ type: 'stage', issue, ok: true, stage: s, why, at })
const failed = (issue, at = 0) => ({ type: 'stage', issue, ok: false, at })
const trust = (pr, round, issue, at = 0) => ({ type: 'trust', pr, round, issue, at })
const turnStart = (at = 0) => ({ type: 'turnStart', at })
const turnEnd = (at = 0) => ({ type: 'turnEnd', at })
// trust.mjs output as the glue normalizes it: spec undefined when the output had no Issue.
const trustFull = (o, at = 0) => ({ type: 'trust', round: null, issue: null, at, ...o })
const run = (events, s = initial()) => events.reduce(reduce, s)
// The first row, before layout, and the band as text lines.
const row = (s, now, isWorking, o = {}) => rows(s, { now, isWorking, ...o })?.[0] ?? null
const working = (s, now, o) => row(s, now, true, o)
const idle = (s, now, o) => row(s, now, false, o)
const text = (s, now, isWorking, o = {}) => lines(render(s, { now, isWorking, columns: WIDE, ...o }))
const pick = (r) => r && { tone: r.tone, stage: r.stage, action: r.action, track: r.track, round: r.round, time: r.time }

test('constants: the skills, stages, track cells and columns the band knows', () => {
  assert.deepEqual(SKILLS, ['triage', 'grilling', 'research', 'spec', 'implement', 'open-pr', 'verify', 'goal'])
  assert.deepEqual(STAGES, ['triage', 'grilling', 'implement', 'open-pr', 'verify', 'resumable', 'wait', 'merge', 'stop', 'done', 'goal'])
  assert.deepEqual(TRACK, ['triage', 'grilling', 'implement', 'open-pr', 'verify', 'merge'])
  assert.deepEqual(COLUMNS, ['symbol', 'number', 'track', 'stage', 'action', 'round', 'time', 'spec', 'pr', 'verdict'])
  assert.equal(MAX_ROWS, 4)
  assert.equal(GAP, 2)
  assert.deepEqual(initial(), { cur: null, waiting: [] })
})

test('AC7: each Band row comes from its events', async (t) => {
  await t.test('claude working: no action', () => {
    const s = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2 * MIN), trust(109, 2, 12, 3 * MIN)])
    assert.deepEqual(pick(working(s, 16 * MIN)), { tone: 'run', stage: 'verify', action: undefined, track: '●●●●◐○', round: 'r2', time: '14m' })
    assert.deepEqual(text(s, 16 * MIN, true), ['▶  #12  ●●●●◐○  verify  r2  14m'])
  })
  await t.test('interview waiting on the person', () => {
    const s = run([skill('goal', 0), stage(108, 'grilling', 1, 'a decision is needed'), turnEnd(2 * MIN)])
    assert.deepEqual(pick(idle(s, 5 * MIN)), { tone: 'you', stage: 'grilling', action: 'needs your answers', track: '●◐○○○○', round: '', time: '3m' })
  })
  await t.test('grilling skill with no stage', () => {
    const s = run([skill('goal', 0), stage(108, 'implement', 1), skill('grilling', 2), turnEnd(3)])
    assert.equal(idle(s, MIN).action, 'needs your answers')
    assert.equal(idle(s, MIN).stage, 'grilling')
    assert.equal(idle(s, MIN).track, '●◐○○○○')
  })
  await t.test('PASS: needs your merge', () => {
    const s = run([skill('verify', 0), trust(109, 1, 12, 1), stage(12, 'merge', 2, 'the verdict for the current head is PASS'), turnEnd(3)])
    assert.deepEqual(pick(idle(s, MIN)), { tone: 'you', stage: 'merge', action: 'needs your merge', track: '●●●●●◐', round: 'r1', time: '0m' })
    assert.deepEqual(text(s, MIN, false), ['◆  #12  ●●●●●◐  merge  needs your merge  r1  0m'])
  })
  await t.test('stop, with each short reason, at the last stage seen', () => {
    const at = (why) => idle(run([skill('goal', 0), stage(12, 'verify', 1), stage(12, 'stop', 2, why), turnEnd(3)]), MIN)
    assert.equal(at('3 verdicts and the newest is NEEDS-FIX').action, 'needs your decision: NEEDS-FIX 3×')
    assert.equal(at('more than one state label: ready, needsInfo').action, 'needs your decision: state labels conflict')
    assert.equal(at('no rule fits: states=[] priority=true').action, 'needs your decision: no rule fits')
    assert.equal(at('something new \u001b[31m').action, 'needs your decision: read the Issue')
    assert.equal(at('x').stage, 'verify')
    assert.equal(at('x').track, '●●●●◐○')
    // No stage seen before the stop: no track, and the stage reads stop.
    const bare = idle(run([skill('goal', 0), stage(12, 'stop', 1, 'x'), turnEnd(2)]), MIN)
    assert.equal(bare.stage, 'stop')
    assert.equal(bare.track, '')
  })
  await t.test('a skill asked a question, the turn ended', () => {
    const s = run([skill('goal', 0), stage(12, 'implement', 1), skill('implement', 2), turnEnd(10 * MIN)])
    assert.deepEqual(pick(idle(s, 13 * MIN)), { tone: 'you', stage: 'implement', action: 'needs your answer above', track: '●●◐○○○', round: '', time: '3m' })
  })
  await t.test('resumable', () => {
    const s = run([skill('goal', 0), stage(93, 'resumable', 1), turnEnd(2)])
    assert.deepEqual(pick(idle(s, 2)), { tone: 'you', stage: 'triage', action: 'reply to read', track: '◐○○○○○', round: '', time: '0m' })
  })
  await t.test('wait', () => {
    const s = run([skill('goal', 0), stage(101, 'wait', 1), turnEnd(5 * MIN)])
    assert.deepEqual(pick(idle(s, 125 * MIN)), { tone: 'other', stage: 'triage', action: 'waits for the requester', track: '◐○○○○○', round: '', time: '2h' })
    assert.deepEqual(text(s, 125 * MIN, false), ['◇  #101  ◐○○○○○  triage  waits for the requester  2h'])
  })
  await t.test('stage.mjs failed', () => {
    const s = run([skill('goal', 0), stage(12, 'verify', 1), failed(12, 2)])
    for (const w of [true, false]) {
      const r = row(s, MIN, w)
      assert.deepEqual([r.tone, r.stage, r.action, r.track], ['unknown', 'verify', 'stage check failed', '●●●●◐○'])
    }
    assert.deepEqual(text(s, MIN, false), ['?  #12  ●●●●◐○  verify  stage check failed'])
  })
  await t.test('done, then gone at the next turn', () => {
    const s = run([skill('goal', 0), stage(12, 'done', 1), turnEnd(2)])
    assert.deepEqual(text(s, MIN, false), ['✓  #12  ●●●●●●  merge'])
    assert.deepEqual(text(s, MIN, true), ['✓  #12  ●●●●●●  merge'])
    assert.equal(render(reduce(s, turnStart(3)), { isWorking: true, now: MIN, columns: WIDE }), null)
  })
  await t.test('a skill with no Issue', () => {
    const s = run([skill('verify', 0)])
    assert.deepEqual(text(s, 3 * MIN, true), ['▶  ●●●●◐○  verify  3m'])
    assert.deepEqual(text(run([skill('goal', 0)]), 3 * MIN, true), ['▶  goal  3m'])
  })
  await t.test('tones follow the symbol', () => {
    const s = run([skill('goal', 0), stage(12, 'merge', 1)])
    assert.equal(working(s, 0).tone, 'run')
    assert.equal(idle(s, 0).tone, 'you')
    assert.equal(idle(run([skill('goal', 0), failed(12, 1)]), 0).tone, 'unknown')
  })
})

test('AC8: open-pr or verify after implement moves the ▶ row with no stage.mjs call', () => {
  let s = run([skill('goal', 0), stage(12, 'implement', 1), skill('implement', 2)])
  assert.deepEqual(pick(working(s, 2 + 5 * MIN)), { tone: 'run', stage: 'implement', action: undefined, track: '●●◐○○○', round: '', time: '5m' })
  s = reduce(s, skill('open-pr', 10 * MIN))
  assert.deepEqual([working(s, 11 * MIN).stage, working(s, 11 * MIN).track, working(s, 11 * MIN).time], ['open-pr', '●●●◐○○', '1m'])
  s = reduce(s, { type: 'pr', pr: 109, issue: 12, at: 11 * MIN })
  s = reduce(s, skill('verify', 12 * MIN))
  assert.deepEqual([working(s, 12 * MIN).stage, working(s, 12 * MIN).track], ['verify', '●●●●◐○'])
  assert.equal(s.cur.pr, 109)
})

test('D8: a turn after a skill asked returns to ▶ while Claude works', () => {
  let s = run([skill('goal', 0), stage(12, 'implement', 1), skill('implement', 2), turnEnd(MIN), turnStart(20 * MIN)])
  assert.deepEqual([working(s, 21 * MIN).tone, working(s, 21 * MIN).time], ['run', '20m'])
  s = reduce(s, turnEnd(22 * MIN))
  assert.deepEqual([idle(s, 25 * MIN).action, idle(s, 25 * MIN).time], ['needs your answer above', '3m'])
  // A stage-derived ◆ row stays while Claude works on something else.
  const m = run([skill('goal', 0), stage(12, 'merge', 1), turnEnd(MIN), turnStart(2 * MIN)])
  assert.equal(working(m, 3 * MIN).action, 'needs your merge')
})

test('D10: a skill after a ◆ merge row starts a new run and keeps the Issue as a row', () => {
  const base = run([skill('goal', 0), stage(12, 'merge', 1), turnEnd(2), turnStart(3)])
  for (const name of ['grilling', 'triage', 'spec']) {
    const s = reduce(base, skill(name, 4))
    assert.equal(s.cur.issue, null, name)
    assert.deepEqual(s.waiting.map((w) => w.issue), [12], name)
    const rs = rows(s, { isWorking: true, now: 4 + MIN })
    assert.deepEqual(rs.map((r) => [r.tone, r.issue, r.stage]), [['run', null, name], ['you', 12, 'merge']], name)
  }
})

test('#238: research keeps the current Issue on the grilling cell', () => {
  const s = run([skill('goal', 0), stage(12, 'grilling', 1), skill('research', 2)])
  assert.equal(s.cur.issue, 12)
  assert.deepEqual(s.waiting, [])
  const r = working(s, 3)
  assert.deepEqual([r.issue, r.stage, r.track], [12, 'research', '●◐○○○○'])
})

test('#408 AC7: a ui-placement skill event changes nothing', () => {
  const s = run([skill('goal', 0), stage(12, 'grilling', 1), skill('grilling', 2)])
  assert.equal(reduce(s, { type: 'skill', skill: 'macro-loop:ui-placement', at: 3 }), s)
})

test('AC9: events with an agentId leave the state unchanged', () => {
  const s = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2)])
  const events = [skill('implement', 3), stage(13, 'merge', 3), failed(12, 3), trust(110, 3, 14, 3), { type: 'pr', pr: 111, at: 3 }, turnEnd(3)]
  for (const ev of events) assert.equal(reduce(s, { ...ev, agentId: 'a1' }), s, ev.type)
  // Garbage is ignored too.
  for (const ev of [null, 42, 'x', {}, { type: 'nope', at: 1 }, stage(-1, 'merge'), stage(1.5, 'merge'), stage('12', 'merge'),
    stage(Infinity, 'merge'), { type: 'pr', pr: 0, at: 1 }, trust(NaN, 1, 12), { type: 'skill', skill: 'other:verify', at: 1 },
    { type: 'skill', skill: 'macro-loop:status', at: 1 }, { type: 'skill', skill: 'verify', at: 1 }, { type: 'skill', skill: 7, at: 1 }])
    assert.equal(reduce(s, ev), s, JSON.stringify(ev))
  assert.doesNotThrow(() => reduce(null, skill('next')))
  assert.doesNotThrow(() => reduce({ cur: 'x', waiting: 5 }, stage(12, 'merge')))
})

test('AC10: a failed stage check gives ? and keeps the Issue number', () => {
  const s = run([skill('goal', 0), stage(12, 'verify', 1)])
  for (const ev of [failed(null, 2), failed(12, 2), stage(12, 'bogus', 2)]) {
    const r = idle(reduce(s, ev), MIN)
    assert.deepEqual([r.tone, r.issue], ['unknown', 12], JSON.stringify(ev))
  }
  // A good check afterwards recovers.
  assert.equal(idle(run([failed(12, 2), stage(12, 'merge', 3)], s), MIN).action, 'needs your merge')
})

test('AC11: a tool.check ask leaves the band unchanged (D9 removed)', () => {
  const s = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2)])
  for (const ev of [{ type: 'ask', id: 'toolu_1', at: 3 }, { type: 'ran', id: 'toolu_1', at: 4 }]) assert.equal(reduce(s, ev), s, ev.type)
  assert.deepEqual(reduce(initial(), { type: 'ask', id: 'toolu_1', at: 1 }), initial())
})

test('AC12: a ◆ row survives unrelated turns, and another Issue adds a row first', () => {
  let s = run([skill('goal', 0), stage(12, 'merge', 1), turnEnd(2 * MIN)])
  for (const ev of [turnStart(3 * MIN), turnEnd(4 * MIN), turnStart(5 * MIN), turnEnd(6 * MIN)]) {
    assert.equal(reduce(s, ev), s, ev.type)
    s = reduce(s, ev)
  }
  assert.equal(idle(s, 9 * MIN).action, 'needs your merge')
  // stage.mjs for another Issue in the same goal run: both rows, the new one first.
  s = run([skill('goal', 10 * MIN), stage(12, 'merge', 10 * MIN), stage(93, 'resumable', 11 * MIN), turnEnd(11 * MIN)])
  assert.deepEqual(rows(s, { now: 12 * MIN }).map((r) => [r.issue, r.action]), [[93, 'reply to read'], [12, 'needs your merge']])
  // A third Issue: the others follow, oldest first.
  s = run([turnStart(12 * MIN), skill('goal', 12 * MIN), stage(108, 'grilling', 12 * MIN), turnEnd(13 * MIN)], s)
  assert.deepEqual(rows(s, { now: 14 * MIN }).map((r) => r.issue), [108, 12, 93])
  // Back to a waiting Issue: it leaves its place and comes first; done, it goes at the next turn.
  s = run([turnStart(15 * MIN), skill('goal', 15 * MIN), stage(12, 'done', 16 * MIN)], s)
  assert.deepEqual(rows(s, { now: 16 * MIN }).map((r) => [r.issue, r.tone]), [[12, 'done'], [93, 'you'], [108, 'you']])
  s = reduce(s, turnStart(17 * MIN))
  assert.deepEqual(rows(s, { now: 17 * MIN }).map((r) => r.issue), [108, 93])
  // A wait row counts too.
  const w = run([skill('goal', 0), stage(101, 'wait', 1), stage(12, 'merge', 2), turnEnd(3)])
  assert.deepEqual(rows(w, { now: MIN }).map((r) => [r.issue, r.tone]), [[12, 'you'], [101, 'other']])
  // One row per Issue.
  const d = run([skill('goal', 0), stage(12, 'merge', 1), stage(13, 'merge', 2), stage(12, 'stop', 3, '3 verdicts'), stage(13, 'merge', 4)])
  assert.deepEqual(d.waiting.map((x) => x.issue), [12])
  assert.equal(d.waiting[0].stage, 'stop')
})

test('AC12: a skill with no Issue adopts one, merging its waiting entry', () => {
  let s = run([skill('verify', 0), trust(109, 2, 12, 1), stage(12, 'merge', 2), turnEnd(3), skill('verify', 4)])
  assert.equal(s.cur.issue, null)
  assert.deepEqual(s.waiting.map((w) => w.issue), [12])
  s = run([stage(12, 'verify', 5)], s)
  assert.equal(s.waiting.length, 0)
  assert.deepEqual(pick(working(s, 5 + MIN)), { tone: 'run', stage: 'verify', action: undefined, track: '●●●●◐○', round: 'r2', time: '1m' })
})

test('AC13: session end for clear or resume clears every row', () => {
  const s = run([skill('goal', 0), stage(12, 'merge', 1), stage(93, 'resumable', 2)])
  for (const reason of ['clear', 'resume']) {
    const e = reduce(s, { type: 'sessionEnd', reason, at: 4 })
    assert.deepEqual(e, initial())
    assert.equal(render(e, { isWorking: false, now: 5, columns: WIDE }), null)
  }
  for (const reason of ['logout', 'prompt_input_exit', 'other', undefined]) assert.equal(reduce(s, { type: 'sessionEnd', reason, at: 4 }), s)
})

// D15: links to the GitHub documents the session observed.
const REPO = { owner: 'o', repo: 'r' }
const GH = 'https://github.com/o/r'
const SPEC = 6018031462
const VERDICT = 777
const labels = (s, o) => Object.values(rows(s, { now: 0, ...o, repo: REPO })[0].links).filter(Boolean).map((l) => l.label)

// Four Issues: ▶ #12 verifying (spec and PR seen), ◆ #7 at merge (all three), ◆ #108 grilling, ◆ #93 new reply.
const four = () => run([
  skill('verify', 0), trustFull({ pr: 110, issue: 7, spec: 5, round: 3, verdict: 9, verdictResult: 'PASS' }, 0), stage(7, 'merge', 0), turnEnd(0),
  skill('goal', 10 * MIN), stage(108, 'grilling', 10 * MIN), turnEnd(10 * MIN),
  skill('goal', 10 * MIN), stage(93, 'resumable', 10 * MIN), turnEnd(10 * MIN),
  skill('goal', 20 * MIN), stage(12, 'verify', 20 * MIN), skill('verify', 20 * MIN), trustFull({ pr: 109, issue: 12, spec: SPEC, round: 2 }, 20 * MIN),
])

test('AC14: as the band narrows, whole columns drop in order and the rest line up', () => {
  const s = four()
  const o = { isWorking: true, now: 34 * MIN, repo: REPO }
  const full = render(s, { ...o, columns: Infinity })
  assert.deepEqual(lines(full), [
    '▶  #12   ●●●●◐○  verify                        r2  14m     [Spec]  [PR#109]',
    '◆  #7    ●●●●●◐  merge     needs your merge    r3  34m     [Spec]  [PR#110]  [Verdict]',
    '◆  #108  ●◐○○○○  grilling  needs your answers      24m',
    '◆  #93   ◐○○○○○  triage    reply to read           24m',
  ])
  const seen = []
  for (let c = 90; c >= 0; c--) {
    const laid = render(s, { ...o, columns: c })
    const cols = laid.columns.map((x) => x.name)
    const key = cols.join(',')
    if (seen.at(-1) !== key) seen.push(key)
    // Symbol, number and stage are never dropped, and every row lines up with the columns.
    for (const keep of ['symbol', 'number', 'stage']) assert.ok(cols.includes(keep), `${c}: ${keep}`)
    const out = lines(laid)
    let offset = 0
    for (const col of laid.columns) {
      for (const [i, r] of laid.rows.entries()) {
        const cell = r.cells.find((x) => x.col === col.name)
        if (cell.text) assert.equal(out[i].slice(offset, offset + cell.text.length), cell.text, `${c}: ${col.name} row ${i}`)
      }
      offset += col.width + GAP
    }
    if (c >= 20) for (const l of out) assert.ok([...l].length <= c, `${c}: ${l}`)
  }
  assert.deepEqual(seen, [
    'symbol,number,track,stage,action,round,time,spec,pr,verdict',
    'symbol,number,track,stage,action,time,spec,pr,verdict',
    'symbol,number,track,stage,action,spec,pr,verdict',
    'symbol,number,track,stage,spec,pr,verdict',
    'symbol,number,track,stage,spec,pr',
    'symbol,number,track,stage,pr',
    'symbol,number,track,stage',
    'symbol,number,stage',
  ])
  // A cell that grows keeps its own column: the links do not move when the time does.
  const at = (now) => lines(render(s, { ...o, now, columns: Infinity }))[0].indexOf('[PR#109]')
  assert.equal(at(21 * MIN), at(20 * MIN + 75 * MIN))
  assert.doesNotThrow(() => layout(null, 10))
  assert.equal(layout([], 10), null)
})

test('AC15: elapsed reads in whole minutes and hours, and moves on the timer alone', () => {
  assert.equal(elapsed(0), '0m')
  assert.equal(elapsed(59_999), '0m')
  assert.equal(elapsed(14 * MIN + 30_000), '14m')
  assert.equal(elapsed(59 * MIN), '59m')
  assert.equal(elapsed(60 * MIN), '1h')
  assert.equal(elapsed(65 * MIN), '1h5m')
  assert.equal(elapsed(120 * MIN), '2h')
  assert.equal(elapsed(-5), '0m')
  assert.equal(elapsed(NaN), '0m')
  assert.equal(elapsed('x'), '0m')
  const s = run([skill('verify', 0)])
  assert.equal(signature(s, 10_000), signature(s, 50_000))
  assert.notEqual(signature(s, 50_000), signature(s, MIN))
  assert.equal(working(s, MIN).time, '1m')
})

test('AC16: with no macro-loop activity nothing is drawn', () => {
  const quiet = run([turnStart(1), { type: 'ask', id: 't', at: 2 }, { type: 'ran', id: 't', at: 3 }, { type: 'pr', pr: 5, at: 4 },
    trust(5, 1, 3, 5), turnEnd(6), { type: 'skill', skill: 'other:verify', at: 7 }, { type: 'sessionEnd', reason: 'clear', at: 8 }])
  assert.deepEqual(quiet, initial())
  assert.equal(rows(quiet, { isWorking: true, now: 9 }), null)
  assert.equal(render(quiet, { isWorking: false, now: 9, columns: WIDE }), null)
  assert.equal(signature(quiet, 9), '')
  assert.equal(render(null, { isWorking: false, now: 9, columns: WIDE }), null)
  assert.deepEqual(lines(null), [])
})

test('reduce never mutates its arguments and returns the same state when nothing changes', () => {
  const s = run([skill('goal', 0), stage(12, 'merge', 1), stage(13, 'resumable', 2)])
  const copy = JSON.parse(JSON.stringify(s))
  const evs = [skill('verify', 3), stage(12, 'stop', 4), failed(null, 5), trust(1, 1, 14, 6), turnEnd(8), turnStart(9),
    { type: 'sessionEnd', reason: 'clear', at: 10 }]
  for (const ev of evs) reduce(s, Object.freeze({ ...ev }))
  assert.deepEqual(s, copy)
  assert.equal(reduce(s, stage(13, 'resumable', 99)), s)
  assert.equal(reduce(initial(), { type: 'sessionEnd', reason: 'clear', at: 1 }).cur, null)
})

test('clean strips control and invisible characters from every cell', () => {
  assert.equal(clean('a\u0000b\u001b[31mc\u007f\u0085\u200b\u200f\u2028\u202e\u2060\u2066\u2069\ufeffd'), 'ab[31mcd')
  assert.equal(clean(12), '12')
  assert.equal(clean({ toString() { throw new Error('x') } }), '')
  const laid = layout([{ tone: 'you', issue: 1, stage: 'x\u202ey', action: 'a\u0000b', links: { pr: { label: 'p\u2066q', href: 'h' } } }], 50)
  assert.deepEqual(lines(laid), ['◆  #1  xy  ab  pq'])
})

test('AC19: every row carries each document the session observed, in its own column, whatever the stage', async (t) => {
  await t.test('nothing observed: no documents, and the number is the Issue link', () => {
    for (const st of ['triage', 'grilling', 'merge']) {
      const r = rows(run([skill('goal', 0), stage(7, st, 1), turnEnd(2)]), { now: 0, repo: REPO })[0]
      assert.deepEqual(r.links, { spec: null, pr: null, verdict: null }, st)
      assert.equal(r.href, `${GH}/issues/7`, st)
    }
  })
  await t.test('each observed document, bracketed, with its address', () => {
    const s = run([skill('verify', 0), trustFull({ pr: 109, round: 1, issue: 12, spec: SPEC, verdict: VERDICT, verdictResult: 'PASS' }, 1),
      stage(12, 'merge', 2, 'the verdict for the current head is PASS'), turnEnd(3)])
    assert.deepEqual(rows(s, { now: 0, repo: REPO })[0].links, {
      spec: { label: '[Spec]', href: `${GH}/issues/12#issuecomment-${SPEC}` },
      pr: { label: '[PR#109]', href: `${GH}/pull/109` },
      verdict: { label: '[Verdict]', href: `${GH}/pull/109#issuecomment-${VERDICT}` },
    })
    const laid = render(s, { now: 0, repo: REPO, columns: WIDE })
    assert.deepEqual(laid.rows[0].cells.filter((c) => ['spec', 'pr', 'verdict'].includes(c.col)).map((c) => [c.col, c.text, c.href]), [
      ['spec', '[Spec]', `${GH}/issues/12#issuecomment-${SPEC}`],
      ['pr', '[PR#109]', `${GH}/pull/109`],
      ['verdict', '[Verdict]', `${GH}/pull/109#issuecomment-${VERDICT}`],
    ])
  })
  await t.test('the stage does not choose: every stage shows all three once seen', () => {
    const seen = trustFull({ pr: 109, round: 2, issue: 12, spec: SPEC, verdict: VERDICT, verdictResult: 'NEEDS-FIX' }, 1)
    for (const [st, why] of [['implement', ''], ['open-pr', ''], ['verify', ''], ['merge', ''], ['stop', '3 verdicts'], ['resumable', ''], ['wait', ''], ['grilling', '']]) {
      const s = run([skill('verify', 0), seen, stage(12, st, 2, why), turnEnd(3)])
      assert.deepEqual(labels(s), ['[Spec]', '[PR#109]', '[Verdict]'], st)
      assert.deepEqual(labels(s, { isWorking: true }), ['[Spec]', '[PR#109]', '[Verdict]'], st)
    }
    assert.deepEqual(labels(run([skill('verify', 0), seen, failed(12, 2)])), ['[Spec]', '[PR#109]', '[Verdict]'])
    assert.deepEqual(labels(run([skill('verify', 0), seen, stage(12, 'done', 2)])), ['[Spec]', '[PR#109]', '[Verdict]'])
  })
  await t.test('the documents line up in their columns across rows', () => {
    const out = lines(render(four(), { isWorking: true, now: 34 * MIN, repo: REPO, columns: WIDE }))
    assert.equal(out[0].indexOf('[Spec]'), out[1].indexOf('[Spec]'))
    assert.equal(out[0].indexOf('[PR#109]'), out[1].indexOf('[PR#110]'))
  })
})

test('AC20: an id not observed leaves its document out and the others stay', () => {
  const v = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2), trustFull({ pr: 109, round: 1 }, 3)])
  assert.deepEqual(labels(v, { isWorking: true }), ['[PR#109]'])
  const p = run([skill('verify', 0), trustFull({ pr: 109, issue: 12, spec: null, verdict: null, verdictResult: 'PASS' }, 1), stage(12, 'merge', 2), turnEnd(3)])
  assert.deepEqual(labels(p), ['[PR#109]'])
  assert.deepEqual(labels(run([skill('goal', 0), stage(12, 'merge', 1), turnEnd(2)])), [])
  assert.deepEqual(labels(run([skill('spec', 0)]), { isWorking: true }), [])
  // A spec needs the Issue number.
  assert.deepEqual(labels(run([skill('spec', 0), trustFull({ issue: 12, spec: SPEC }, 1)]), { isWorking: true }), ['[Spec]'])
  // trust.mjs --pr with no Issue keeps the spec seen before; a spec of null clears it.
  const kept = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2), trustFull({ issue: 12, spec: SPEC }, 3), trustFull({ pr: 109 }, 4)])
  assert.deepEqual(labels(kept, { isWorking: true }), ['[Spec]', '[PR#109]'])
  assert.deepEqual(labels(reduce(kept, trustFull({ issue: 12, spec: null }, 5)), { isWorking: true }), ['[PR#109]'])
  // A new PR drops the old PR's verdict.
  const moved = run([skill('goal', 0), stage(12, 'implement', 1), skill('implement', 2),
    trustFull({ pr: 109, issue: 12, verdict: VERDICT, verdictResult: 'NEEDS-FIX' }, 3), { type: 'pr', pr: 110, issue: 12, at: 4 }])
  assert.equal(moved.cur.pr, 110)
  assert.deepEqual(labels(moved, { isWorking: true }), ['[PR#110]'])
  // Garbage ids are not observed.
  const g = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2), trustFull({ pr: 109, issue: 12, spec: -1, verdict: 1.5, verdictResult: 'MAYBE' }, 3)])
  assert.deepEqual(labels(g, { isWorking: true }), ['[PR#109]'])
  assert.equal(g.cur.verdict, null)
  for (const ev of [trustFull({ pr: NaN, issue: 12 }), trustFull({ pr: 109, issue: '12' }), trustFull({})]) assert.equal(reduce(g, ev), g, JSON.stringify(ev))
})

test('AC21: owner and repo come from https, git@ and ssh:// remotes; any other gives no links and a plain number', () => {
  for (const url of ['https://github.com/o/r.git', 'https://github.com/o/r', 'https://github.com/o/r/', 'git@github.com:o/r.git',
    'git@github.com:o/r', 'ssh://git@github.com/o/r', 'ssh://git@github.com/o/r.git', 'ssh://git@github.com:22/o/r',
    'https://token@github.com/o/r.git', ' https://github.com/o/r.git\r\n'])
    assert.deepEqual(repoOf(url), REPO, url)
  assert.deepEqual(repoOf('https://github.com/juhyeonni/cc-plugins.git'), { owner: 'juhyeonni', repo: 'cc-plugins' })
  for (const url of ['https://gitlab.com/o/r.git', 'http://github.com/o/r', 'git@gitlab.com:o/r.git', 'https://github.com/o',
    'https://github.com/o/r/x', 'https://github.com.evil.io/o/r', 'file:///c/repo', 'C:\\repo', '../r', '', 'https://github.com/o/..',
    'https://github.com/o/r\u001b]8;;x', 'https://github.com/o/r?x=1', null, undefined, 42, {}])
    assert.equal(repoOf(url), null, String(url))
  const s = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2 * MIN), trustFull({ pr: 109, round: 2, issue: 12, spec: SPEC }, 3 * MIN)])
  const o = { isWorking: true, now: 16 * MIN, columns: WIDE }
  for (const repo of [null, repoOf('https://gitlab.com/o/r.git'), undefined, 'o/r', { owner: 'o' }]) {
    const laid = render(s, { ...o, repo })
    assert.deepEqual(lines(laid), ['▶  #12  ●●●●◐○  verify  r2  14m'], String(repo))
    assert.equal(laid.rows[0].cells.find((c) => c.col === 'number').href, undefined, String(repo))
    assert.equal(signature(s, 16 * MIN, repo), signature(s, 16 * MIN))
  }
  // With a remote the signature changes, so the glue redraws once the remote is read.
  assert.notEqual(signature(s, 16 * MIN, REPO), signature(s, 16 * MIN))
})

test('AC22: every row\'s Issue number links to its Issue', () => {
  const laid = render(four(), { isWorking: true, now: 34 * MIN, repo: REPO, columns: WIDE })
  assert.deepEqual(laid.rows.map((r) => r.cells.find((c) => c.col === 'number').href),
    [12, 7, 108, 93].map((n) => `${GH}/issues/${n}`))
  // The number keeps its link at every width.
  for (let c = 0; c <= 80; c++) assert.equal(render(four(), { isWorking: true, now: 0, repo: REPO, columns: c }).rows[0].cells[1].href, `${GH}/issues/12`)
})

test('AC24: the track shows the D16 cells, moves back after NEEDS-FIX, and keeps its place on stop and a failed check', () => {
  assert.equal(track(null), '')
  assert.equal(track(-1), '')
  assert.equal(track(0), '◐○○○○○')
  assert.equal(track(6), '●●●●●●')
  const at = (st) => idle(run([skill('goal', 0), stage(12, st, 1), turnEnd(2)]), MIN).track
  assert.deepEqual(['triage', 'wait', 'resumable', 'grilling', 'implement', 'open-pr', 'verify', 'merge'].map(at),
    ['◐○○○○○', '◐○○○○○', '◐○○○○○', '●◐○○○○', '●●◐○○○', '●●●◐○○', '●●●●◐○', '●●●●●◐'])
  // Skills move it while they run.
  assert.equal(working(run([skill('spec', 0)]), 0).track, '●◐○○○○')
  // A NEEDS-FIX verdict sends the Issue back to implement: the run that fixes it, the
  // implement skill or stage.mjs saying implement, moves the track back.
  const nf = run([skill('goal', 0), stage(12, 'verify', 1), skill('verify', 2),
    trustFull({ pr: 109, issue: 12, verdict: VERDICT, verdictResult: 'NEEDS-FIX' }, 3), turnEnd(4), turnStart(5), skill('implement', 6)])
  assert.equal(working(nf, 7).track, '●●◐○○○')
  const again = run([turnEnd(8), turnStart(9), skill('goal', 10), stage(12, 'implement', 11)], nf)
  assert.equal(working(again, 12).track, '●●◐○○○')
  // stop and a failed check keep the last position.
  const v = run([skill('goal', 0), stage(12, 'open-pr', 1)])
  assert.equal(idle(run([stage(12, 'stop', 2, 'x'), turnEnd(3)], v), MIN).track, '●●●◐○○')
  assert.equal(idle(reduce(v, failed(12, 2)), MIN).track, '●●●◐○○')
  // done fills it.
  assert.equal(idle(reduce(v, stage(12, 'done', 2)), MIN).track, '●●●●●●')
})

test('AC25: past four Issues the band shows four rows and a +N more row', () => {
  const five = run([skill('goal', 30 * MIN), stage(101, 'wait', 30 * MIN), turnEnd(30 * MIN)], four())
  assert.equal(rows(five, { now: 0 }).length, 5)
  const out = lines(render(five, { now: 31 * MIN, columns: WIDE }))
  assert.equal(out.length, 5)
  assert.equal(out[4], '+1 more')
  assert.match(out[0], /^◇ {2}#101/)
  const six = run([skill('goal', 31 * MIN), stage(55, 'merge', 31 * MIN), turnEnd(31 * MIN)], five)
  assert.equal(lines(render(six, { now: 32 * MIN, columns: WIDE }))[4], '+2 more')
  assert.equal(render(four(), { now: 0, columns: WIDE }).more, null)
})

test('a goal row comes first, its children under it, and merge is the person\'s turn', () => {
  const g = run([skill('goal', 0), stage(26, 'goal', 1, '2 of 4 children done')])
  const r = working(g, MIN, {})
  assert.deepEqual([r.issue, r.stage, r.tone, r.track], [26, 'goal 2/4', 'run', '■■□□'])
  const kids = run([stage(27, 'verify', 2)], g)
  assert.deepEqual(rows(kids, { now: MIN, isWorking: true }).map((x) => x.issue), [26, 27])
  const m = run([stage(26, 'merge', 3, 'every child passed'), turnEnd(4)], kids)
  assert.deepEqual(pick(idle(m, MIN)).action, 'needs your merges')
  assert.equal(idle(m, MIN).tone, 'you')
  assert.equal(run([stage(26, 'done', 5)], m).goal, undefined)
})

test('a trust output for the known tracking Issue changes no row (#237 AC1)', () => {
  const g = run([skill('goal', 0), stage(26, 'goal', 1, '2 of 4 children done'), skill('verify', 2), stage(27, 'verify', 2)])
  for (const ev of [trustFull({ issue: 26, spec: 5 }, 3), trustFull({ issue: 26, spec: 5, tracking: true }, 3)]) {
    const s = reduce(g, ev)
    assert.equal(s, g, JSON.stringify(ev))
    assert.deepEqual(rows(s, { now: MIN, isWorking: true }).map((x) => x.issue), [26, 27])
    assert.equal(s.cur.issue, 27)
  }
})

test('a trust output with the tracking keys makes its Issue the goal\'s and drops its Run row (#237 AC2)', () => {
  const before = run([skill('goal', 0), skill('verify', 1), stage(27, 'verify', 1), trustFull({ issue: 26, spec: null }, 2)])
  assert.deepEqual(rows(before, { now: MIN, isWorking: true }).map((x) => x.issue), [26, 27])
  const s = reduce(before, trustFull({ issue: 26, spec: null, tracking: true }, 3))
  assert.equal(s.goal.issue, 26)
  assert.equal(s.cur.issue, 27)
  assert.equal(s.cur.running, true)
  assert.deepEqual(s.waiting, [])
  assert.deepEqual(rows(s, { now: MIN, isWorking: true }).map((x) => x.issue), [26, 27])
  // A stage of goal identifies it the same way.
  const viaStage = reduce(before, stage(26, 'goal', 3, '0 of 2 children done'))
  assert.deepEqual([viaStage.goal.issue, viaStage.cur.issue, viaStage.waiting.length], [26, 27, 0])
})

test('the glue reads the tracking keys where trust.mjs prints them, under issue (#237 AC2)', async () => {
  const { bashEvents } = await import(pathToFileURL(join(ROOT, 'plugins/macro-loop/hooks/mod.mjs')).href)
  const out = (issue) => ({ result: { stdout: JSON.stringify({ configFile: true, config: {}, trusted: ['o'], issue }) + '\n' } })
  const cmd = 'node /x/macro-loop/scripts/trust.mjs --issue 26'
  const [ev] = bashEvents(cmd, out({ number: 26, spec: null, records: [{ child: 27, comment: 1 }], recordWarnings: [] }), 3)
  assert.deepEqual([ev.type, ev.issue, ev.tracking], ['trust', 26, true])
  assert.equal(bashEvents(cmd, out({ number: 26, spec: null }), 3)[0].tracking, false)
  const before = run([skill('goal', 0), skill('verify', 1), stage(27, 'verify', 1), trustFull({ issue: 26, spec: null }, 2)])
  assert.deepEqual(rows(reduce(before, ev), { now: MIN, isWorking: true }).map((x) => x.issue), [26, 27])
})

test('a trust output without the tracking keys still focuses its Issue (#237 AC3)', () => {
  const g = run([skill('goal', 0), stage(26, 'goal', 1), skill('verify', 2), stage(27, 'verify', 2)])
  const s = reduce(g, trustFull({ issue: 28, spec: 5, tracking: false }, 3))
  assert.equal(s.cur.issue, 28)
  assert.deepEqual(rows(s, { now: MIN, isWorking: true }).map((x) => x.issue), [26, 28, 27])
})

const held = (issue, on, at = 0) => ({ type: 'held', issue, held: on, at })
const goalOf = (...events) => run([skill('goal', 0), stage(26, 'goal', 1, '0 of 2 children done'), ...events])
const childRow = (s, issue = 27) => rows(s, { now: MIN, isWorking: false }).find((r) => r.issue === issue)

test('AC1, AC3: under a goal, a child whose stage check needs a decision reads held; without a goal it reads grilling', () => {
  const ask = stage(27, 'grilling', 2, 'a decision is needed: D3')
  const g = goalOf(ask, turnEnd(3))
  assert.deepEqual(pick(childRow(g)), { tone: 'you', stage: 'held', action: 'needs your answers', track: '●◐○○○○', round: '', time: '0m' })
  assert.equal(idle(g, MIN).action, 'needs your answers')
  assert.match(text(g, MIN, false)[1], /^◆ {2}└ #27 {2}●◐○○○○ {2}held +needs your answers/)
  assert.deepEqual(pick(idle(run([ask, turnEnd(3)]), MIN)), { tone: 'you', stage: 'grilling', action: 'needs your answers', track: '●◐○○○○', round: '', time: '0m' })
})

test('AC2: the needs-decision label marks a child held under a goal; its next other stage check or the label\'s removal clears it', () => {
  const g = goalOf(stage(27, 'grilling', 2), turnEnd(3))
  const on = run([held(27, true, 4)], g)
  assert.deepEqual([childRow(on).stage, childRow(on).action], ['held', 'needs your answers'])
  assert.deepEqual([childRow(run([stage(27, 'implement', 5)], on)).stage], ['implement'])
  assert.equal(childRow(run([held(27, false, 5)], on)).stage, 'grilling')
  const other = run([held(31, true, 4)], g)
  assert.deepEqual([childRow(other).stage, childRow(other, 31).stage], ['grilling', 'held'])
  assert.equal(idle(run([stage(27, 'grilling', 2), held(27, true, 4)]), MIN).stage, 'grilling')
})

// #239: an execute run's carried Issues, as the glue reads them from execute.mjs.
const execute = (run, at = 0) => ({ type: 'execute', run, at })
const carried = () => run([skill('goal', 0), execute([{ number: 12, start: 'implement' }, { number: 13, start: 'verify' }], MIN)])
const view = (s, now, isWorking) => rows(s, { now, isWorking }).map((r) => [r.issue, r.tone, r.stage, r.track, r.time])

test('#239 AC1: every Issue a run carries shows ▶ running at its start cell, whoever works', () => {
  const s = carried()
  for (const w of [true, false])
    assert.deepEqual(view(run([turnEnd(2 * MIN)], s), 5 * MIN, w), [[12, 'run', 'running', '●●◐○○○', '4m'], [13, 'run', 'running', '●●●●◐○', '4m']], String(w))
  assert.deepEqual(text(s, 5 * MIN, false), ['▶  #12  ●●◐○○○  running  4m', '▶  #13  ●●●●◐○  running  4m'])
})

test('#239 AC2: a trust.mjs --pr for #13 ends its working state and sets its PR and round; #12 goes on', () => {
  const s = run([trustFull({ pr: 109, round: 2, issue: 13, spec: 555, verdict: 777 }, 3 * MIN)], carried())
  const [r12, r13] = rows(s, { now: 5 * MIN, isWorking: true })
  assert.deepEqual([r12.issue, r12.tone, r12.stage], [12, 'run', 'running'])
  assert.deepEqual([r13.issue, r13.tone, r13.stage, r13.action, r13.round, r13.time], [13, 'you', 'verify', 'report to read', 'r2', '2m'])
  assert.deepEqual([s.waiting[1].pr, s.waiting[1].verdict, s.waiting[1].spec], [109, 777, 555])
  // A stage check ends it too and sets the row as today.
  const st = run([stage(12, 'merge', 4 * MIN), turnEnd(4 * MIN)], s)
  assert.deepEqual(pick(idle(st, 5 * MIN)), { tone: 'you', stage: 'merge', action: 'needs your merge', track: '●●●●●◐', round: '', time: '1m' })
})

test('#239 AC3: execute.mjs --report ends every row the run carried, at its last state', () => {
  const s = run([trustFull({ pr: 109, round: 2, issue: 13 }, 2 * MIN), { type: 'report', at: 3 * MIN }], carried())
  for (const w of [true, false])
    assert.deepEqual(rows(s, { now: 5 * MIN, isWorking: w }).map((r) => [r.issue, r.tone, r.action, r.track]),
      [[12, 'you', 'report to read', '●●◐○○○'], [13, 'you', 'report to read', '●●●●◐○']])
  // A later turn does not bring them back to ▶.
  assert.deepEqual(rows(run([turnStart(6 * MIN)], s), { now: 7 * MIN, isWorking: true }).map((r) => r.tone), ['you', 'you'])
  // So does the session clearing.
  assert.equal(rows(reduce(carried(), { type: 'sessionEnd', reason: 'clear', at: 2 * MIN }), {}), null)
})

test('#239 AC4: left Issues get no working row; an Issue already a row keeps its documents', () => {
  const s = run([skill('verify', 0), trustFull({ pr: 109, round: 1, issue: 12, spec: 555, verdict: 777 }, 0), turnEnd(1),
    execute([{ number: 12, start: 'verify' }], MIN)])
  assert.deepEqual(s.waiting, [])
  assert.deepEqual([s.cur.carried, s.cur.pr, s.cur.round, s.cur.spec, s.cur.verdict], [true, 109, 1, 555, 777])
  // Only run items with a known start count; left never reaches the band.
  const g = run([execute([{ number: 0, start: 'verify' }, { number: 14, start: 'bogus' }, { number: 15 }, 'x'], MIN)])
  assert.equal(rows(g, {}), null)
})

// #241: goal #242 of 5 children, 1 done, with three child rows.
const goalBand = () => run([
  skill('goal', 0), stage(242, 'goal', 0, '1 of 5 children done'),
  stage(237, 'merge', 0), turnEnd(0),
  stage(240, 'wait', 0), turnEnd(0),
  stage(239, 'verify', 0), skill('verify', 0),
])
const numbers = (laid) => laid.rows.map((r) => r.cells.find((c) => c.col === 'number').text)

test('#241 AC1: a goal\'s children read as a tree and its track is a bar of its children', () => {
  const laid = render(goalBand(), { isWorking: true, now: MIN, columns: WIDE })
  assert.deepEqual(numbers(laid), ['#242', '├ #239', '├ #237', '└ #240'])
  assert.equal(laid.rows[0].cells.find((c) => c.col === 'track').text, '■□□□□')
  assert.deepEqual([bar(0, 3), bar(3, 3), bar(9, 2), bar(1, 0), bar(null, 2)], ['□□□', '■■■', '■■', '', '□□'])
  // Past four rows, the last child shown closes the tree.
  const more = render(run([stage(1, 'wait', 0), turnEnd(0)], goalBand()), { now: MIN, columns: WIDE })
  assert.deepEqual(numbers(more), ['#242', '├ #1', '├ #237', '└ #240'])
  assert.equal(more.more, '+1 more')
})

test('#241 AC2: in a goal band the columns after the number line up on every row', () => {
  const laid = render(goalBand(), { now: MIN, columns: WIDE, repo: REPO })
  const out = lines(laid)
  // The number column is as wide as the widest prefixed number, and each row draws its own.
  assert.equal(laid.columns.find((c) => c.name === 'number').width, [...'├ #239'].length)
  assert.deepEqual(out.map((l) => [...l].slice(3, 9).join('').trimEnd()), ['#242', '├ #239', '├ #237', '└ #240'])
  for (const col of ['track', 'stage', 'time']) {
    const at = out.map((l, i) => [...l].join('').indexOf(laid.rows[i].cells.find((c) => c.col === col).text))
    assert.equal(new Set(at).size, 1, `${col}\n${out.join('\n')}`)
  }
})

test('#241 AC3: without a goal, number cells and tracks are as today', () => {
  const laid = render(four(), { isWorking: true, now: 34 * MIN, columns: WIDE })
  assert.deepEqual(numbers(laid), ['#12', '#7', '#108', '#93'])
  assert.deepEqual(laid.rows.map((r) => r.cells.find((c) => c.col === 'track').text), ['●●●●◐○', '●●●●●◐', '●◐○○○○', '◐○○○○○'])
  assert.ok(laid.rows.every((r) => r.cells.every((c) => c.branch === undefined)))
})

test('#409 AC11: goal with an ordinary Issue shows that Issue and no goal row; a tracking Issue still gets its goal row', () => {
  const one = run([skill('goal', 0), stage(12, 'implement', 1)])
  assert.deepEqual(text(one, MIN, true), ['▶  #12  ●●◐○○○  implement  1m'])
  const tracked = run([skill('goal', 0), stage(26, 'goal', 1, '2 of 4 children done'), stage(27, 'verify', 2)])
  assert.deepEqual(rows(tracked, { now: MIN, isWorking: true }).map((r) => [r.issue, r.stage]), [[26, 'goal 2/4'], [27, 'verify']])
  // Before any check, and for an Issue that could not be read.
  assert.equal(working(run([skill('goal', 0)]), MIN).stage, 'goal')
  assert.deepEqual(rows(run([skill('goal', 0), failed(12, 1)]), { now: MIN, isWorking: true }).map((r) => [r.issue, r.tone]), [[12, 'unknown']])
})

test('#409 D8: an Issue goal takes up after another one gets a row of its own, with no skill of the other', () => {
  const s = run([skill('verify', 0), stage(7, 'verify', 1), skill('goal', 2), stage(12, 'implement', 3)])
  assert.deepEqual(rows(s, { now: MIN, isWorking: true }).map((r) => [r.issue, r.tone, r.stage]), [[12, 'run', 'implement'], [7, 'you', 'verify']])
})

// #417: what a PR created, a failed check, a run's result and a merge do to the rows, from the
// commands the session runs (the glue) to the rows drawn.
const { bashEvents } = await import(pathToFileURL(join(ROOT, 'plugins/macro-loop/hooks/mod.mjs')).href)
const ran = (command, stdout = '', more = {}) => bashEvents(command, { result: { stdout, stderr: '', ...more } }, 5)
const create = (head, pr = 414) => ran(`gh api -X POST repos/{owner}/{repo}/pulls -f title='x' ${head} -f base='main' -F draft=true -F body=@/tmp/b.md --jq '.html_url'`, `https://github.com/o/r/pull/${pr}\n`)
const merge = (pr, stdout = '{"sha":"abc","merged":true,"message":"Pull Request successfully merged"}', more) =>
  ran(`gh api -X PUT repos/{owner}/{repo}/pulls/${pr}/merge -f merge_method=merge`, stdout, more)
const docs = (s, issue) => {
  const r = rows(s, { now: 10, repo: REPO }).find((x) => x.issue === issue)
  return r && [r.links.spec?.label, r.links.pr?.label, r.links.verdict?.label]
}
const rowFor = (s, issue, o = {}) => rows(s, { now: 10, ...o })?.find((r) => r.issue === issue)
// #13 waits, #12 is current; both have a PR and a verdict.
const two = () => run([skill('goal', 0), stage(13, 'verify', 1), trustFull({ pr: 113, round: 1, issue: 13, spec: 513, verdict: 713 }, 1),
  stage(12, 'verify', 2), trustFull({ pr: 112, round: 2, issue: 12, spec: 512, verdict: 712 }, 2)])

test('#417 AC1: a PR created goes on the row of the Issue its head branch names', () => {
  const s = run(create("-f head='13-add-clamp'"), two())
  assert.deepEqual(docs(s, 13), ['[Spec]', '[PR#414]', undefined])
  assert.deepEqual(docs(s, 12), ['[Spec]', '[PR#112]', '[Verdict]'])
})

test('#417 AC2: a PR whose head names no Issue with a row changes no row', () => {
  for (const head of ["-f head='release/1.2.0'", '-f head="$BRANCH"', "-f head='99-other'", '', "-f head='12-a' -f head='13-b'"]) {
    const s = two()
    assert.equal(run(create(head), s), s, head)
  }
})

test('#417 AC3: a PR whose head names the current Issue goes on its row', () => {
  for (const head of ["-f head='12-fix'", "-f head='owner:12-fix'", '-f head=12-fix', '-f "head=12-fix"', "--raw-field 'head=12-fix'"])
    assert.deepEqual(docs(run(create(head), two()), 12), ['[Spec]', '[PR#414]', undefined], head)
})

test('#417 AC4, AC5: a row whose check failed stays with what was seen until a check succeeds', () => {
  for (const pre of [[], [skill('verify', 3)]]) {
    const before = run([stage(12, 'merge', 2), ...pre], two())
    const { track: t } = rowFor(before, 12)
    const keeps = (s) => {
      const r = rowFor(s, 12)
      assert.deepEqual([r.tone, r.action, r.track, r.round], ['unknown', 'stage check failed', t, 'r2'])
      assert.deepEqual(docs(s, 12), ['[Spec]', '[PR#112]', '[Verdict]'])
    }
    let s = run([failed(12, 3), stage(13, 'implement', 4)], before)
    keeps(s)
    s = reduce(s, failed(12, 5))
    keeps(s)
    // Reading its documents is no stage check.
    keeps(run([stage(13, 'implement', 6), trustFull({ pr: 112, round: 2, issue: 12, spec: 512, verdict: 712 }, 7)], s))
    s = run([stage(12, 'merge', 8), turnEnd(9)], s)
    assert.deepEqual([rowFor(s, 12).action, rowFor(s, 12).round], ['needs your merge', 'r2'])
    assert.deepEqual(docs(s, 12), ['[Spec]', '[PR#112]', '[Verdict]'])
  }
})

test('#417 AC4: a failed check after a new skill took the row back keeps it', () => {
  const before = run([stage(12, 'merge', 2), turnEnd(3), turnStart(4), skill('verify', 5)], two())
  const s = run([failed(12, 6), stage(13, 'implement', 7)], before)
  const r = rowFor(s, 12)
  assert.deepEqual([r.tone, r.action, r.track, r.round], ['unknown', 'stage check failed', '●●●●●◐', 'r2'])
  assert.deepEqual(docs(s, 12), ['[Spec]', '[PR#112]', '[Verdict]'])
})

test('#417 AC4, AC5: a failed row taken back by its documents stays failed until a check succeeds', () => {
  const read = trustFull({ pr: 112, round: 2, issue: 12, spec: 512, verdict: 712 }, 6)
  for (const next of [[], [stage(13, 'implement', 4)]]) {
    let s = run([stage(12, 'merge', 2), failed(12, 3), ...next, turnEnd(4), skill('verify', 5), read, turnEnd(7)], two())
    const r = rowFor(s, 12)
    assert.deepEqual([r.tone, r.action, r.track, r.round], ['unknown', 'stage check failed', '●●●●●◐', 'r2'])
    assert.deepEqual(docs(s, 12), ['[Spec]', '[PR#112]', '[Verdict]'])
    s = run([stage(12, 'merge', 8), turnEnd(9)], s)
    assert.equal(rowFor(s, 12).action, 'needs your merge')
  }
})

test('#417 AC6: a failed check of an Issue never read leaves with the next Issue', () => {
  for (const pre of [[], [skill('verify', 0)]]) {
    const s = run([...pre, stage(13, 'verify', 1), failed(999, 2)])
    assert.equal(rowFor(s, 999).tone, 'unknown')
    assert.equal(rowFor(reduce(s, stage(13, 'verify', 3)), 999), undefined)
  }
})

test('#417 AC7: a carried row reads verify once its PR is checked, whatever an earlier verdict says', () => {
  for (const verdict of [null, 777]) {
    const r = rowFor(run([trustFull({ pr: 109, round: 2, issue: 12, verdict }, 3)], carried()), 12)
    assert.deepEqual([r.tone, r.stage, r.action, r.track], ['you', 'verify', 'report to read', '●●●●◐○'])
  }
})

test('#417 AC8: a carried row with no PR check keeps its start stage after the report', () => {
  const r = rowFor(reduce(carried(), { type: 'report', at: 3 }), 12)
  assert.deepEqual([r.stage, r.action, r.track], ['implement', 'report to read', '●●◐○○○'])
})

test('#417 AC9: a successful merge marks the PR\'s row done, and it leaves at the next turn', () => {
  for (const [issue, pr] of [[12, 112], [13, 113]]) {
    for (const out of [undefined, 'true\t1c725043\tPull Request successfully merged', 'true']) {
      const s = run(merge(pr, out), two())
      assert.equal(rowFor(s, issue).tone, 'done')
      assert.match(text(s, 10, false).find((l) => l.includes(`#${issue}`)), /^✓/)
      const other = issue === 12 ? 13 : 12
      assert.equal(rowFor(s, other).tone, 'you')
      assert.deepEqual(rows(reduce(s, turnStart(11)), { now: 12 }).map((r) => r.issue), [other])
      // Its documents read again do not bring the merge back.
      assert.equal(rowFor(run([trustFull({ pr, round: 2, issue }, 11)], s), issue).tone, 'done')
    }
  }
})

const PUT = 'gh api -X PUT repos/{owner}/{repo}/pulls/112/merge'

test('#417 AC9: a merge counts by its success, whatever it prints', () => {
  for (const [command, out] of [
    [`${PUT} --jq .sha`, '1c725043\n'],
    [`${PUT} --silent`, ''],
    [`${PUT} > /dev/null && echo merged`, 'merged\n'],
    [`cd /repo && ${PUT} --silent 2>&1`, ''],
    [`${PUT} --jq '"\\(.sha) \\(.merged)"'`, '1c725043 true\n'],
    [`${PUT} --jq '"merged=\\(.merged)"'`, 'merged=true\n'],
    [`${PUT} \\\n  -f merge_method=merge --silent\n`, ''],
    [`${PUT} -f sha="$(git rev-parse HEAD | head -1)" --silent`, ''],
    [`${PUT} --jq '.sha | .[0:7]'`, '1c72504\n'],
    // The exit code may be another command's: GitHub's message says it merged.
    [`${PUT} | jq -r .message`, 'Pull Request successfully merged\n'],
    [`${PUT}; git fetch origin`, '{"sha":"abc","merged":true,"message":"Pull Request successfully merged"}\n'],
  ]) assert.equal(rowFor(run(ran(command, out), two()), 12).tone, 'done', command)
})

test('#417 AC9: a merged row a new skill takes back by its documents stays done', () => {
  const before = run([stage(13, 'merge', 2), stage(12, 'merge', 2), turnEnd(3), turnStart(4)], two())
  for (const pre of [[], [skill('verify', 5)]]) {
    const s = run([...merge(113), ...pre, trustFull({ pr: 113, round: 1, issue: 13 }, 6)], before)
    assert.deepEqual([rowFor(s, 13).tone, rowFor(s, 13).track], ['done', '●●●●●●'])
    assert.deepEqual(rows(run([turnEnd(7), turnStart(8)], s), { now: 9 }).map((r) => r.issue), [12])
  }
})

test('#417 AC10: a merge that fails, or of a PR no row holds, changes no row', () => {
  const refused = '{"message":"Pull Request is not mergeable","status":"405"}gh: Pull Request is not mergeable (HTTP 405)'
  const s = two()
  assert.equal(run(merge(999), s), s)
  assert.equal(run(merge(112, refused), s), s)
  assert.equal(run(bashEvents('gh api -X PUT repos/o/r/pulls/112/merge', { isError: true, text: refused }, 5), s), s)
  assert.equal(run(merge(112, 'true', { stderr: 'gh: Not Found (HTTP 404)' }), s), s)
  // An exit code that may not be the merge's says nothing.
  for (const command of [`${PUT} --silent || true`, `${PUT} --silent; echo ok`, `${PUT} 2>/dev/null | cat`, `${PUT} --silent &`,
    `${PUT} --silent\necho ok`, `echo "$(${PUT} --jq .sha 2>/dev/null)"`, `echo "\`${PUT} --silent\`"`])
    assert.equal(run(ran(command, 'ok\n'), s), s, command)
  // Nor does another call's output, or one merge's message for another merge.
  const body = '{"message":"Pull Request is not mergeable","status":"405"}'
  const done = 'Pull Request successfully merged\n'
  for (const [command, out] of [
    [`${PUT} 2>/dev/null; gh api repos/o/r/pulls/112 --jq .mergeable`, `${body}true\n`],
    [`${PUT} 2>/dev/null; gh api repos/o/r/pulls/112 --jq .mergeable`, `${body}\ntrue\n`],
    [`${PUT} 2>/dev/null; gh api repos/o/r/pulls/7`, `${body}\n{"number":7,"merged":true}\n`],
    [`${PUT} 2>/dev/null; gh api -X PUT repos/o/r/pulls/113/merge --jq .message`, `${body}\n${done}`],
    [`${PUT} 2>/dev/null; gh api -X PUT repos/o/r/pulls/$P/merge --jq .message`, `${body}\n${done}`],
    [`! ${PUT} 2>/dev/null`, body],
    [`echo "$(${PUT} -f sha=$(git rev-parse HEAD) 2>/dev/null)"`, body],
  ]) assert.equal(run(ran(command, out), s), s, command)
  // Reading whether a PR is merged merges nothing.
  assert.equal(run(ran('gh api repos/o/r/pulls/112 --jq .mergeable', 'true'), s), s)
})

// #422: a merge call counts only where the shell runs it.
const MERGE_112 = 'gh api -X PUT repos/o/r/pulls/112/merge'
const MERGE_113 = 'gh api -X PUT repos/o/r/pulls/113/merge'

test('#422 AC1: a merge call that is only quoted text changes no row', () => {
  const s = two()
  for (const command of [
    `echo "${MERGE_112}"`,
    `echo '${MERGE_112}'`,
    `gh api -X POST repos/o/r/issues/12/comments -f body='Run ${MERGE_112} to merge' --jq .id`,
    `gh api -X POST repos/o/r/issues/12/comments -f body="Run ${MERGE_112} to merge" --jq .id`,
    `gh api -X PUT repos/o/r/issues/12/lock -f note="${MERGE_112}"`,
    `echo "it's \\"quoted\\" && ${MERGE_112}"`,
    `echo $'it\\'s && ${MERGE_112}'`,
    `echo $'a \\\\\\' && ${MERGE_112}'`,
    `gh api -X POST repos/o/r/issues/12/comments -f body=$'It\\'s approved. Run git fetch && ${MERGE_112} to merge' --jq .id`,
    `echo "$'" '&& ${MERGE_112}'`,
    `echo ${MERGE_112}`,
    `git status # ${MERGE_112}`,
  ]) assert.equal(run(ran(command, 'ok\n'), s), s, command)
  // GitHub's message in the output is not about a merge that is only text.
  for (const command of [`echo '${MERGE_112}'; cat log`, `cat <<'TXT'\n${MERGE_112}\nTXT`,
    `cat <<-"TXT" <<B\nit's\n\tTXT\n${MERGE_112}\nB\necho ok`, `cat <<TXT\n${MERGE_112}`])
    assert.equal(run(ran(command, 'Pull Request successfully merged\n'), s), s, command)
})

test('#422 AC2: a quoted merge call beside a real one marks only the real one\'s row', () => {
  for (const command of [`echo "${MERGE_112}" && ${MERGE_113} --silent`, `echo '${MERGE_112}' && ${MERGE_113} --silent`]) {
    const s = run(ran(command), two())
    assert.deepEqual([rowFor(s, 12).tone, rowFor(s, 13).tone], ['you', 'done'], command)
  }
})

test('#422 AC3: a merge the shell runs still marks its row done', () => {
  for (const [command, out = ''] of [
    ['gh api -X PUT "repos/o/r/pulls/112/merge" --silent'],
    ["gh api --method=PUT '/repos/o/r/pulls/112/merge' --silent"],
    [`${MERGE_112} -f commit_title="Merge it; it's done" -f merge_method='merge'`, 'Pull Request successfully merged'],
    [`${MERGE_112} -f commit_title='Merge it'`],
    [`git fetch origin && ${MERGE_112} --silent`],
    [`echo $'it\\'s \\\\' && ${MERGE_112} --silent`],
    [`grep -q ok <<< "$x" && ${MERGE_112} --silent`],
    [`grep -q ok <<<ok && ${MERGE_112} --silent`],
    [`git fetch && 2>/dev/null > out.json ${MERGE_112} 2>&1`],
    [`cat > b.md <<'E' && ${MERGE_112} --jq .message\nit's\nE`, 'Pull Request successfully merged\n'],
    [`cat > b.md <<-E\n\tit's\n\tE\n${MERGE_112} --jq .message`, 'Pull Request successfully merged\n'],
    [`(cd /repo && GH_PAGER=cat ${MERGE_112} --silent)`],
    [`echo "$(${MERGE_112} --jq .message)"`, 'Pull Request successfully merged\n'],
    [`if ${MERGE_112} --jq .message; then echo ok; fi`, 'Pull Request successfully merged\nok\n'],
    [`${MERGE_112} -f commit_message="$(cat <<'TXT'\nit's in\nTXT\n)"`, 'Pull Request successfully merged'],
  ]) assert.equal(rowFor(run(ran(command, out), two()), 12).tone, 'done', command)
})

// #433: the verifiers and the security reviewer a session starts in the background.
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9001122334'
const REVIEW_WAIT = 'the security review for this head has not reported (round 1, head a1b2c3d)'
const { agentEvent } = await import(pathToFileURL(join(ROOT, 'plugins/macro-loop/hooks/mod.mjs')).href)
const launch = (id, type, prompt, at = 0, result = {}) =>
  agentEvent?.({ subagent_type: type, prompt }, { result: { status: 'async_launched', agentId: id, ...result } }, at) ?? null
const verifier = (id, issue, at, result) => launch(id, 'macro-loop:verifier', `Axis: spec\nIssue: #${issue}\nSpec comment: 5\nHead: ${HEAD}`, at, result)
const reviewer = (id, at, head = HEAD) => launch(id, 'macro-loop:security-reviewer', `Axis: security\nBase: origin/main\nHead: ${head}`, at)
const agentEnd = (id, at) => ({ type: 'agentEnd', id, at })
const agentTurn = (id, at) => ({ type: 'agentTurn', id, at })
const verified = () => run([skill('goal', 0), stage(12, 'verify', 0), skill('verify', 0), trustFull({ pr: 109, round: 1, issue: 12, head: HEAD }, 0)])
const passed = (why = 'the verdict for the current head is PASS', st = 'merge') => run([stage(12, st, MIN, why)], verified())
const says = (r) => [r.tone, r.stage, r.action, r.track]

test('#433 AC1: a row reads verify while a verifier of its Issue runs, also after the turn ended', () => {
  let s = run([verifier('a', 12, MIN), verifier('b', 12, MIN), turnEnd(2 * MIN)], verified())
  assert.deepEqual(says(idle(s, 3 * MIN)), ['run', 'verify', undefined, '●●●●◐○'])
  assert.equal(idle(s, 3 * MIN).time, '3m')
  s = reduce(s, agentEnd('a', 4 * MIN))
  assert.equal(idle(s, 5 * MIN).tone, 'run')
  s = reduce(s, agentEnd('b', 6 * MIN))
  assert.deepEqual(says(idle(s, 7 * MIN)), ['you', 'verify', 'needs your answer above', '●●●●◐○'])
  // The row has waited on the person since the last verifier ended, not since the turn did.
  assert.equal(idle(s, 7 * MIN).time, '1m')
})

test('#433 AC1: a row that is not the current one shows its verifier too', () => {
  const s = run([verifier('a', 12, MIN), stage(13, 'implement', 2 * MIN), turnEnd(2 * MIN)], verified())
  assert.deepEqual(rows(s, { now: 3 * MIN }).map((r) => [r.issue, r.tone, r.stage]), [[13, 'you', 'implement'], [12, 'run', 'verify']])
})

test('#433 AC1: a goal row is not the person\'s turn while only its child\'s verifier runs', () => {
  const s = goalOf(stage(27, 'verify', 2), verifier('a', 27, 3), turnEnd(4))
  assert.deepEqual([idle(s, MIN).tone, idle(s, MIN).action], ['run', undefined])
  assert.equal(idle(reduce(s, agentEnd('a', 5)), MIN).action, 'needs your answer above')
  const w = goalOf(stage(27, 'verify', 2), trustFull({ pr: 109, issue: 27, head: HEAD }, 2), stage(27, 'wait', 2, REVIEW_WAIT), reviewer('r', 3), turnEnd(4))
  assert.equal(idle(w, MIN).tone, 'run')
  assert.equal(idle(reduce(w, agentEnd('r', 5)), MIN).action, 'needs a security review')
})

test('#433 AC3: an agent that names no row, and any other agent, changes no row', () => {
  const s = run([turnEnd(1)], verified())
  for (const ev of [verifier('a', 99, 2), reviewer('b', 2, 'f'.repeat(40)), agentEnd('zz', 2), agentTurn('zz', 2)]) {
    assert.ok(ev)
    assert.equal(reduce(s, ev), s, JSON.stringify(ev))
  }
  assert.equal(launch('c', 'general-purpose', 'Issue: #12'), null)
  assert.equal(launch('c', 'macro-loop:verifier', 'no identifiers'), null)
  // One that ran in the foreground has ended, a teammate's end is not known, a refused one never ran.
  assert.equal(verifier('c', 12, 2, { status: 'completed' }), null)
  assert.equal(verifier('c', 12, 2, { status: 'teammate_spawned' }), null)
  assert.equal(agentEvent({ subagent_type: 'macro-loop:verifier', prompt: 'Issue: #12' }, { deny: 'no' }, 2), null)
  // A row whose PR was seen with no head cannot tell whose reviewer it is.
  const blind = run([skill('verify', 0), trustFull({ pr: 109, issue: 12 }, 0), turnEnd(1)])
  assert.equal(reduce(blind, reviewer('b', 2)), blind)
})

test('#433 AC3: the glue reads the PR\'s head from trust.mjs', () => {
  const out = JSON.stringify({ config: {}, pr: { number: 109, closes: 12, head: HEAD, round: 1 }, issue: { number: 12, spec: 5 } }) + '\n'
  assert.equal(ran('node /x/macro-loop/scripts/trust.mjs --pr 109', out)[0].head, HEAD)
})

test('#433 AC4: after a PASS the merge is the person\'s, and the row names a review that runs', () => {
  let s = run([reviewer('r', MIN), turnEnd(2 * MIN)], passed())
  assert.deepEqual(says(idle(s, 5 * MIN)), ['you', 'merge', 'needs your merge · review running', '●●●●●◐'])
  assert.deepEqual(text(s, 5 * MIN, false), ['◆  #12  ●●●●●◐  merge  needs your merge · review running  r1  3m'])
  s = reduce(s, agentEnd('r', 5 * MIN))
  assert.deepEqual(says(idle(s, 6 * MIN)), ['you', 'merge', 'needs your merge', '●●●●●◐'])
  assert.equal(idle(s, 6 * MIN).time, '4m')
  // A reviewer that waited for agents of its own goes on.
  assert.equal(idle(reduce(s, agentTurn('r', 7 * MIN)), 8 * MIN).action, 'needs your merge · review running')
  // A short head names the same PR.
  assert.equal(idle(run([reviewer('r', MIN, HEAD.slice(0, 7)), turnEnd(2)], passed()), MIN).action, 'needs your merge · review running')
})

test('#433 AC4: the head survives the row leaving and coming back', () => {
  const s = run([turnEnd(2 * MIN), skill('verify', 3 * MIN), trustFull({ issue: 12, spec: 5 }, 3 * MIN), stage(12, 'merge', 3 * MIN), reviewer('r', 3 * MIN), turnEnd(4 * MIN)], passed())
  assert.equal(idle(s, 5 * MIN).action, 'needs your merge · review running')
})

test('#433 AC5: a wait for the security review sits on the merge cell', () => {
  let s = run([turnEnd(2 * MIN)], passed(REVIEW_WAIT, 'wait'))
  assert.deepEqual(says(idle(s, 3 * MIN)), ['you', 'merge', 'needs a security review', '●●●●●◐'])
  s = reduce(s, reviewer('r', 3 * MIN))
  assert.deepEqual(says(idle(s, 4 * MIN)), ['run', 'merge', 'review running', '●●●●●◐'])
  s = reduce(s, agentEnd('r', 5 * MIN))
  assert.deepEqual([idle(s, 6 * MIN).action, idle(s, 6 * MIN).time], ['needs a security review', '1m'])
  // A skill that starts for another Issue, or takes the row back, loses none of it.
  const other = run([skill('implement', 7 * MIN), stage(13, 'implement', 7 * MIN), turnEnd(8 * MIN)], s)
  assert.deepEqual(says(rowFor(other, 12)), ['you', 'merge', 'needs a security review', '●●●●●◐'])
  const back = run([skill('verify', 7 * MIN), trustFull({ pr: 109, round: 2, issue: 12, head: HEAD }, 7 * MIN), turnEnd(8 * MIN)], s)
  assert.deepEqual([idle(back, 9 * MIN).stage, idle(back, 9 * MIN).action], ['merge', 'needs a security review'])
  const asked = idle(run([turnEnd(2 * MIN)], passed('waiting for the requester; offer a draft of the questions', 'wait')), 3 * MIN)
  assert.deepEqual(says(asked), ['other', 'triage', 'waits for the requester', '◐○○○○○'])
})

test('#433 AC6: no old wording is left in the band or its document', async () => {
  const { readFileSync } = await import('node:fs')
  const old = /merge the PRs?|answer Qs|answer queue|(?<!your )answer above|\bdecide: |read report|read reply|\(requester\)/
  for (const f of ['hooks/band.mjs', 'BAND.md']) assert.doesNotMatch(readFileSync(join(ROOT, 'plugins/macro-loop', f), 'utf8'), old, f)
})

test('#433: a session cleared forgets its agents', () => {
  const s = run([verifier('a', 12, 1), { type: 'sessionEnd', reason: 'clear', at: 2 }], verified())
  assert.deepEqual(s, initial())
})

test('#433: agent events never mutate the state', () => {
  const freeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o) } return o }
  let s = freeze(passed())
  for (const ev of [verifier('a', 12, 2), reviewer('r', 2), agentEnd('r', 3), agentTurn('r', 4), agentEnd('a', 5)]) {
    const next = reduce(s, ev)
    assert.notEqual(next, s, JSON.stringify(ev))
    s = freeze(next)
  }
})

// #436: every command the band reads counts only where the shell runs it.
const STAGE_12 = 'node /x/scripts/stage.mjs --issue 12'
const STAGE_433 = 'node /x/scripts/stage.mjs --issue 433'
const REPORT_RUN = 'node /x/scripts/execute.mjs --report /tmp/r.json'
const MERGE_STAGE = '{"stage":"merge","why":"x","gate":true}\n'
const asText = (c) => [`echo '${c}'`, `echo "${c}"`, `echo ${c}`, `grep -rn '${c}' docs`, `cat > a.md <<'TXT'\n${c}\nTXT`, `git status # ${c}`]
const working433 = () => run([skill('goal', 0), stage(433, 'implement', 1)])

test('#436 AC1: a stage check that is only text changes no row', () => {
  const s = working433()
  for (const command of asText(STAGE_12)) for (const out of ['ok\n', MERGE_STAGE])
    assert.equal(run(ran(command, out), s), s, command)
})

test('#436 AC2: a report that is only text leaves the run\'s rows running', () => {
  const s = carried()
  for (const command of asText(REPORT_RUN)) assert.equal(run(ran(command, 'ok\n'), s), s, command)
})

test('#436 AC3: a quoted stage check beside a real one changes only the real one\'s row', () => {
  for (const command of [`echo '${STAGE_12}'; ${STAGE_433}`, `echo "${STAGE_12}" && ${STAGE_433}`, `cat <<T\n${STAGE_12}\nT\n${STAGE_433}`]) {
    const s = run([...ran(command, MERGE_STAGE), turnEnd(9)], working433())
    assert.deepEqual(rows(s, { now: 10 }).map((r) => [r.issue, r.stage]), [[433, 'merge']], command)
  }
})

const TRUST_OUT = JSON.stringify({ config: {}, issue: { number: 12, spec: 999 }, pr: { number: 777, round: 3, closes: 12, head: HEAD, lastVerdict: 888 } }) + '\n'
const ADD_HELD = "gh api -X POST repos/o/r/issues/12/labels -f labels[]=needs-decision"
const DROP_HELD = 'gh api -X DELETE repos/o/r/issues/12/labels/needs-decision'
const OTHERS = [
  ['node /x/scripts/trust.mjs --issue 12 --pr 777', TRUST_OUT],
  ['node /x/scripts/execute.mjs 12 13', '{"run":[{"number":12,"stage":"implement"}],"skip":[]}\n'],
  ['gh api -X POST repos/o/r/pulls -f head=12-fix -F draft=true --jq .html_url', 'https://github.com/o/r/pull/777\n'],
  [ADD_HELD, '[]\n'],
  [DROP_HELD, '[]\n'],
]

test('#436 AC4: the other commands the band reads change no row when they are only text', () => {
  for (const [c, out] of OTHERS) for (const command of asText(c)) {
    assert.deepEqual(ran(command, out), [], command)
    const s = two()
    assert.equal(run(ran(command, out), s), s, command)
  }
})

test('#436 AC5: a call inside another shell changes no row', () => {
  for (const shell of ['bash -c', 'sh -c', 'eval']) for (const [c, s] of [[STAGE_12, working433()], [REPORT_RUN, carried()]])
    assert.equal(run(ran(`${shell} "${c}"`, MERGE_STAGE), s), s, `${shell} ${c}`)
})

test('#436 AC6: each command still counts however the shell runs it', () => {
  const forms = (script, args) => [
    `node "/x/scripts/${script}" ${args}`, `node '/x/my scripts/${script}' ${args}`, `cd /repo && node /x/scripts/${script} ${args}`,
    `GH_TOKEN=x node /x/scripts/${script} ${args}`, `R=/x/scripts; node $R/${script} ${args}`, `node "$R/${script}" ${args}`,
    `O=$(node /x/scripts/${script} ${args}); echo "$O"`, `echo "$(node /x/scripts/${script} ${args})"`, `/x/scripts/${script} ${args}`,
    `node --no-warnings /x/scripts/${script} ${args} 2>&1 | tail -1`, `"/opt/my node/node" "C:\\x\\scripts\\${script}" ${args}`,
  ]
  const types = (command, out) => ran(command, out).map((ev) => ev.type)
  for (const [script, args, out, type] of [
    ['stage.mjs', '--issue 12', MERGE_STAGE, 'stage'], ['stage.mjs', '--issue=12', MERGE_STAGE, 'stage'], ['stage.mjs', '--issue "12"', MERGE_STAGE, 'stage'],
    ['trust.mjs', '--pr 777', TRUST_OUT, 'trust'], ['trust.mjs', '--issue=12', TRUST_OUT, 'trust'],
    ['execute.mjs', '12 13', OTHERS[1][1], 'execute'], ['execute.mjs', '--report /tmp/r.json', '', 'report'],
  ]) for (const command of forms(script, args)) assert.deepEqual(types(command, out), [type], command)

  const around = (c) => [c, `cd /repo && ${c}`, `GH_PAGER=cat ${c}`, `O=$(${c}); echo "$O"`, c.replace(/repos\/\S+/, '"$&"'), c.replace(/repos\/\S+/, "'/$&'"),
    c.replace(/-X (\w+)/, '--method $1'), c.replace(/-X (\w+)/, '--method=$1'), c.replace(/-X (\w+)/, '-X$1')]
  for (const command of around(OTHERS[2][0])) {
    const [ev] = ran(command, OTHERS[2][1])
    assert.deepEqual([ev?.type, ev?.pr, ev?.issue], ['pr', 777, 12], command)
  }
  assert.deepEqual(ran(ADD_HELD, '[]\n').map((ev) => [ev.type, ev.issue, ev.held]), [['held', 12, true]])
  const add = ADD_HELD.replace(/labels\[\]=.*/, "'$&'")
  for (const [c, on] of [[add, true], [add.replace('-X POST ', ''), true], [DROP_HELD, false]])
    for (const command of around(c).filter((x) => c !== DROP_HELD || !x.startsWith('O='))) assert.deepEqual(ran(command, '[]\n').map((ev) => [ev.type, ev.issue, ev.held]), [['held', 12, on]], command)
})

test('#436: a label removed inside $(...) counts, which it did not before', () => {
  assert.deepEqual(ran(`O=$(${DROP_HELD}); echo "$O"`, '[]\n').map((ev) => [ev.type, ev.issue, ev.held]), [['held', 12, false]])
})

test('#436 AC7: a stage check that ran and failed draws its row', () => {
  for (const [r, command] of [[{ isError: true, text: 'boom' }, STAGE_12], [{ result: { stdout: 'no json\n' } }, `cd /repo && ${STAGE_12}`]]) {
    const row = rowFor(run(bashEvents(command, r, 5), two()), 12)
    assert.deepEqual([row.tone, row.action], ['unknown', 'stage check failed'], command)
  }
})
