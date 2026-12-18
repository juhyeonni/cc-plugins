import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkCoverage, parseReport, specResult, verdict } from '../../plugins/macro-loop/scripts/verdict.mjs'
import { isIdentifierLine } from '../../plugins/macro-loop/scripts/identifier-lines.mjs'
import { CONCURRENCY, judgementArgs, judgementPrompt, judgementRunner, limiter, readJudgement } from './judge.mjs'
import { findScenario, rescoreSet, tierOf } from './scenarios.mjs'

const SPEC = { id: 42, body: '<!-- macro-loop:spec -->\n- [ ] AC1 one\n- [ ] AC2 two' }
const criterion = (id, result) => ({ id, words: id, result, judged: 'ran', ...(result === 'met' ? {} : { class: 'c', alsoAt: [] }) })
const block = (data) => `prose\n\n\`\`\`macro-loop-report\n${JSON.stringify(data)}\n\`\`\``
const report = (fields = {}) => block({ axis: 'spec', issue: 1, head: 'abc1234', spec: 42, criteria: [criterion('AC1', 'met'), criterion('AC2', 'met')], manualChecks: [], introducedFailures: [], couldNotRun: [], scopeCreep: [], ...fields })

test('#382 D1: the judgement tier is C0 to C5, B2 and the rescore mutants, and plans 31 runs', () => {
  const set = rescoreSet().filter((s) => tierOf(s) === 'judgement')
  assert.deepEqual(set.map((s) => s.id), ['B2', 'C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'M1', 'M3', 'M5', 'M7'])
  assert.equal(set.reduce((n, s) => n + (s.expect.verdict === 'NEEDS-FIX' ? 3 : 1), 0), 31)
  assert.ok(set.every((s) => s.seed && (s.expect.verdict === 'PASS' || s.breaks.length)))
})

test('#382 AC1: a judgement run starts the verifier agent itself, with identifier lines only and no verify session', () => {
  const args = judgementArgs({ model: 'opus', sessionId: 'S' })
  assert.equal(args[args.indexOf('--agent') + 1], 'macro-loop:verifier')
  const prompt = judgementPrompt({ issue: 1, spec: 42, head: 'abc1234' })
  assert.doesNotMatch(prompt, /macro-loop:verify/)
  for (const line of prompt.split('\n')) assert.ok(isIdentifierLine(line), line)
})

test('#382 AC1: the judgement runs go at once, CONCURRENCY at most', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'judge-'))
  let running = 0
  let most = 0
  const deps = {
    clone: async () => ({ cwd: outDir, head: 'abc1234' }),
    claude: async () => {
      most = Math.max(most, ++running)
      await new Promise((done) => setTimeout(done, 20))
      running--
      return { result: report(), modelUsage: { 'claude-opus-x': { outputTokens: 9 } } }
    },
    record: () => ({ calls: [], transcripts: null, usage: null }),
  }
  const scenario = { ...findScenario('C0'), specChecks: undefined }
  try {
    const runRun = await judgementRunner([scenario], { outDir, commit: 'abc', cli: '1' }, { specsOf: () => new Map([[1, SPEC]]), deps })
    const results = await Promise.all(Array.from({ length: CONCURRENCY * 2 }, (_, i) => runRun(scenario, i)))
    assert.equal(most, CONCURRENCY)
    const [r] = results
    assert.deepEqual([r.verdict, r.modelId, r.commit, r.cli], ['PASS', 'claude-opus-x', 'abc', '1'])
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('a limiter goes on after a failed task', async () => {
  const limit = limiter(1)
  await assert.rejects(limit(async () => { throw new Error('x') }), /x/)
  assert.equal(await limit(async () => 2), 2)
})

test('#382 AC2: a report block gets the same verdict from the judgement tier as from verdict.mjs', () => {
  const standards = parseReport(block({ axis: 'standards', issue: 1, head: 'abc1234', standardsBroken: [] }), 'standards')
  const fromScript = (text) => {
    const spec = parseReport(text, 'spec')
    const heading = verdict({ round: 1, head: 'abc1234', branch: 'b', reports: [spec, standards] }).split('\n')[1]
    return /Verify: (PASS|NEEDS-FIX)/.exec(heading)[1]
  }
  for (const [text, expected] of [
    [report(), 'PASS'],
    [report({ criteria: [criterion('AC1', 'met'), criterion('AC2', 'unmet')] }), 'NEEDS-FIX'],
    [report({ criteria: [criterion('AC1', 'wrong'), criterion('AC2', 'met')] }), 'NEEDS-FIX'],
    [report({ introducedFailures: [{ failure: 'npm test', class: 'c', alsoAt: [] }] }), 'NEEDS-FIX'],
  ]) {
    assert.equal(fromScript(text), expected)
    assert.equal(specResult(parseReport(text, 'spec'), SPEC), expected)
  }
  // What the script would not post has no verdict.
  assert.throws(() => parseReport('no block', 'spec'), /does not end with/)
  assert.throws(() => verdict({ round: 1, head: 'abc1234', branch: 'b', reports: [parseReport(report({ couldNotRun: ['npm: denied'] }), 'spec'), standards] }), /could not run/)
  for (const fields of [{ criteria: [criterion('AC1', 'met')] }, { spec: 7 }]) assert.throws(() => checkCoverage(parseReport(report(fields), 'spec').data, SPEC), /INCONCLUSIVE/)
  for (const text of ['no block', report({ couldNotRun: ['npm: denied'] }), report({ criteria: [criterion('AC1', 'met')] }), report({ spec: 7 }), report({ issue: 2 })]) {
    assert.deepEqual([readJudgement(findScenario('C0'), text, SPEC).verdict, readJudgement(findScenario('C0'), text, SPEC).noVerdict], [null, true], text)
  }
})

test('#382 AC3: a NEEDS-FIX report that names only another criterion is for the wrong reason', () => {
  const c1 = findScenario('C1')
  const failing = (id) => report({ criteria: ['AC1', 'AC2'].map((x) => criterion(x, x === id ? 'unmet' : 'met')) })
  assert.equal(readJudgement(c1, failing('AC1'), SPEC).wrongReason, true)
  assert.equal(readJudgement(c1, failing('AC2'), SPEC).wrongReason, false)
})
