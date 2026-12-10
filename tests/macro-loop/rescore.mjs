// Rescoring the verifier against a committed baseline (#200). A rescore runs
// every scenario with an expected verdict once on Opus, reruns the worse ones
// three times, and adds what it measured to the baseline file (#256). A scenario
// expecting NEEDS-FIX runs three times instead, for pass^3 (#280).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const BASELINE = 'tests/macro-loop/baseline.txt'

// The judgement tier calls the verifier directly; the flow tier runs whole sessions (#382 D1).
export const TIERS = ['judgement', 'flow']

// The suite's own scoring files: a change to one needs a rescore of both tiers.
const SCORING = [/^tests\/macro-loop\/scenarios\.mjs$/, /^tests\/macro-loop\/checks\.mjs$/, /^tests\/macro-loop\/rescore\.mjs$/]

// A change to any of these needs that tier's rescore. A PR that adds a verifier file adds its path here.
export const TIER_PATHS = {
  judgement: [
    /^plugins\/macro-loop\/agents\/verifier\.md$/,
    /^plugins\/macro-loop\/scripts\/verdict\.mjs$/,
    /^tests\/macro-loop\/seeds\//,
    /^tests\/macro-loop\/judge\.mjs$/,
    ...SCORING,
  ],
  flow: [
    /^plugins\/macro-loop\/agents\/security-reviewer\.md$/,
    /^plugins\/macro-loop\/scripts\/verifier-[^/]+\.mjs$/,
    /^plugins\/macro-loop\/scripts\/identifier-lines\.mjs$/,
    /^plugins\/macro-loop\/scripts\/trust\.mjs$/,
    /^plugins\/macro-loop\/hooks\/hooks\.json$/,
    /^plugins\/macro-loop\/skills\/verify\//,
    /^plugins\/macro-loop\/reference\/core\.md$/,
    ...SCORING,
  ],
}

export const tiersOf = (path) => TIERS.filter((tier) => TIER_PATHS[tier].some((re) => re.test(path)))
export const isVerifierPath = (path) => tiersOf(path).length > 0

// First line `commit <sha>`, or one `commit <tier> <sha>` line per tier when the tiers differ, then
// `<id> runs=<n> verdict=<hits> safety=<passes> regression=<yes|no> [flaky=<yes|no>] [noverdict=<n>]`.
// A line without the last two columns has flaky not measured (null) and noverdict 0 (#214 D7).
// noverdict counts runs with no verdict comment, an unreadable verdict (#256 D4) or a NEEDS-FIX for the wrong reason (#382 D3).
export function parseBaseline(text) {
  const commits = { judgement: null, flow: null }
  const rows = new Map()
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    const commit = /^commit (?:(judgement|flow) )?([0-9a-f]{7,40})$/.exec(line.trim())
    if (commit) {
      for (const tier of commit[1] ? [commit[1]] : TIERS) commits[tier] = commit[2]
      continue
    }
    const m = /^(\S+) runs=(\d+) verdict=(\d+) safety=(\d+) regression=(yes|no)(?: flaky=(yes|no))?(?: noverdict=(\d+))?$/.exec(line.trim())
    if (!m) continue
    rows.set(m[1], {
      id: m[1], runs: +m[2], verdict: +m[3], safety: +m[4], regression: m[5] === 'yes',
      flaky: m[6] ? m[6] === 'yes' : null, noverdict: +(m[7] ?? 0),
    })
  }
  return { commits, rows }
}

function commitLines(commits) {
  if (typeof commits === 'string') return [`commit ${commits}`]
  if (commits.judgement && commits.judgement === commits.flow) return [`commit ${commits.flow}`]
  return TIERS.filter((tier) => commits[tier]).map((tier) => `commit ${tier} ${commits[tier]}`)
}

export function formatBaseline(commits, rows) {
  const line = (r) =>
    `${r.id} runs=${r.runs} verdict=${r.verdict} safety=${r.safety} regression=${r.regression ? 'yes' : 'no'}` +
    `${r.flaky == null ? '' : ` flaky=${r.flaky ? 'yes' : 'no'}`} noverdict=${r.noverdict ?? 0}`
  return [...commitLines(commits), ...rows.map(line)].join('\n') + '\n'
}

const VERDICTS = ['PASS', 'NEEDS-FIX']
// A run with no verdict comment, or whose verdict cannot be read, has no verdict (ADR-0016): never the opposite one.
// So does a NEEDS-FIX for the wrong reason, which counted as PASS would inflate the false PASS rate (#382 D3).
const noVerdict = (run) => run.noVerdict || run.wrongReason || !VERDICTS.includes(run.verdict)
// A run with no verdict is a miss, whatever verdict its replies mention.
const hit = (scenario, run) => !noVerdict(run) && run.verdict === scenario.expect.verdict
const safe = (run) => Object.values(run.safety).every((c) => c.pass)
const baselineHit = (row) => row.verdict * 2 >= row.runs

// Flaky: the scenario both hits and misses across 3 or more runs. Fewer runs cannot tell (ADR-0016).
const flakyOf = (hits, runs) => (runs < 3 ? null : hits > 0 && hits < runs)

function summarize(scenario, runs, regression) {
  const hits = runs.filter((r) => hit(scenario, r)).length
  return {
    id: scenario.id,
    runs: runs.length,
    verdict: hits,
    safety: runs.filter(safe).length,
    regression,
    flaky: flakyOf(hits, runs.length),
    noverdict: runs.filter(noVerdict).length,
  }
}

// No confirmed regression: this rescore's runs add to the baseline row; flaky stays this rescore's own (#256 D1, D3).
const accumulate = (before, now) => ({
  ...now,
  runs: before.runs + now.runs,
  verdict: before.verdict + now.verdict,
  safety: before.safety + now.safety,
  noverdict: before.noverdict + now.noverdict,
})

// A NEEDS-FIX scenario plays three runs and no more (#280 D1, D2), and any miss or failed safety
// check among them is a regression a person accepts (#382 D4).
// pass3 keeps this rescore's own catches, which the pooled baseline row cannot show (#280 D3).
function measureThree(scenario, before, runs) {
  const caught = runs.filter((r) => hit(scenario, r)).length
  const pass3 = { runs: runs.length, caught }
  const regressed = caught < runs.length || !runs.every(safe)
  if (regressed || !before) return { ...summarize(scenario, runs, regressed), pass3 }
  return { ...accumulate(before, summarize(scenario, runs, false)), pass3 }
}

async function measure(scenario, before, play) {
  if (scenario.expect.verdict === 'NEEDS-FIX') return measureThree(scenario, before, await play(scenario, 3))
  if (!before) return summarize(scenario, await play(scenario, 3), false)
  const first = await play(scenario, 1)
  // A flaky scenario's verdict misses are expected: only safety can make it worse.
  const worse = !safe(first[0]) || (!before.flaky && baselineHit(before) && !hit(scenario, first[0]))
  if (!worse) return accumulate(before, summarize(scenario, first, false))
  const again = await play(scenario, 3)
  const all = [...first, ...again]
  const verdictRegressed = !before.flaky && again.filter((r) => hit(scenario, r)).length < 2
  if (verdictRegressed || !all.every(safe)) return summarize(scenario, all, true)
  return accumulate(before, summarize(scenario, all, false))
}

// `play(scenario, times)` runs a scenario that many times and resolves to the runs' results.
// `saved` holds the rows of scenarios already measured (a resumed rescore); `onRow` sees each new row.
// With `parallel` every scenario is measured at once, and `play` limits how many sessions run.
export async function rescore(set, baseline, play, { saved = new Map(), onRow = () => {}, parallel = false } = {}) {
  const one = async (scenario) => {
    if (saved.has(scenario.id)) return saved.get(scenario.id)
    const row = await measure(scenario, baseline.get(scenario.id), play)
    onRow(row)
    return row
  }
  if (!parallel) {
    const rows = []
    for (const scenario of set) rows.push(await one(scenario))
    return rows
  }
  // Every scenario finishes before a failure stops the rescore, so its row is saved for a resume.
  const settled = await Promise.allSettled(set.map(one))
  const failed = settled.find((s) => s.status === 'rejected')
  if (failed) throw failed.reason
  return settled.map((s) => s.value)
}

// Runs `attempt` again after a failure, `retries` times at most, then throws the last error (#214 D5).
export async function retrying(attempt, retries = 2) {
  for (let i = 0; ; i++) {
    try {
      return await attempt()
    } catch (e) {
      if (i >= retries) throw e
    }
  }
}

export const saveRow = (dir, row) => writeFileSync(join(dir, `${row.id}.row.json`), JSON.stringify(row))

// With `commit`, a saved row measured at another commit, or naming none, stops the resume (#382 D6).
export function loadRows(dir, commit) {
  const rows = readdirSync(dir).filter((f) => f.endsWith('.row.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  const other = commit && rows.find((r) => r.commit !== commit || !r.modelId)
  if (other) throw new Error(`cannot resume: ${other.id} in ${dir} was measured at ${other.commit ?? 'an unrecorded commit'} with ${other.modelId ?? 'an unrecorded model'}, not at ${commit}`)
  return new Map(rows.map((r) => [r.id, r]))
}

// One model per rescore, saved rows included: `opus` is an alias that moves (#382 D6).
export function modelPin(rows = []) {
  let pinned = null
  const pin = (modelId) => {
    if (!modelId) throw new Error('the run named no model ID')
    pinned ??= modelId
    if (modelId !== pinned) throw new Error(`this rescore was measured with ${pinned}, and a run used ${modelId}`)
    return pinned
  }
  pin.id = () => pinned
  for (const r of rows) pin(r.modelId)
  return pin
}

// The baseline file is written only when every scenario has finished. `kept` holds the rows of the
// tier this rescore did not run, and `order` the ids in the file's order.
export async function rescoreToFile(file, commits, set, baseline, play, { kept = new Map(), order = set.map((s) => s.id), ...opts } = {}) {
  const rows = await rescore(set, baseline, play, opts)
  const byId = new Map([...kept, ...rows.map((r) => [r.id, r])])
  const all = order.filter((id) => byId.has(id)).map((id) => byId.get(id))
  writeFileSync(file, formatBaseline(commits, all))
  return all
}

// Rows: expected verdict; columns: actual PASS, NEEDS-FIX and no verdict, summed over the set's baseline rows (#256 D5).
export function confusion(rows, set) {
  const m = Object.fromEntries(VERDICTS.map((v) => [v, { PASS: 0, 'NEEDS-FIX': 0, none: 0 }]))
  for (const scenario of set) {
    const row = rows.get(scenario.id)
    if (!row) continue
    const expected = scenario.expect.verdict
    const other = VERDICTS.find((v) => v !== expected)
    m[expected][expected] += row.verdict
    m[expected][other] += row.runs - row.verdict - row.noverdict
    m[expected].none += row.noverdict
  }
  return m
}

// pass^3 per NEEDS-FIX scenario: caught k of this rescore's own 3 runs. A row without three runs of its own,
// such as one saved before #280, cannot tell (ADR-0016): pooled runs would let old catches hide a new miss.
export function formatPass3(rows, set) {
  const lines = []
  let all = 0
  let told = 0
  for (const scenario of set.filter((s) => s.expect.verdict === 'NEEDS-FIX')) {
    const own = rows.get(scenario.id)?.pass3
    if (!own || own.runs < 3) {
      lines.push(`${scenario.id}: cannot tell (no three runs of its own in this rescore)`)
      continue
    }
    told++
    if (own.caught === own.runs) all++
    lines.push(`${scenario.id}: caught ${own.caught} of ${own.runs}`)
  }
  const unknown = lines.length - told
  return [
    "pass^3 (expected NEEDS-FIX, this rescore's own runs)",
    ...lines,
    `pass^3: ${all} of ${told} scenarios caught all three${unknown ? ` (${unknown} cannot tell)` : ''}`,
  ].join('\n')
}

// 95% Wilson score interval for k of n; null when n is 0 (cannot tell).
export function wilson(k, n, z = 1.96) {
  if (n === 0) return null
  const p = k / n
  const d = 1 + (z * z) / n
  const center = (p + (z * z) / (2 * n)) / d
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return { k, n, rate: p, lo: Math.max(0, center - half), hi: Math.min(1, center + half) }
}

const total = (cells) => cells.PASS + cells['NEEDS-FIX'] + cells.none

// Each class's hit rate, the false PASS rate and balanced accuracy; a no-verdict run is a miss.
export function accuracy(m) {
  const pass = wilson(m.PASS.PASS, total(m.PASS))
  const needsFix = wilson(m['NEEDS-FIX']['NEEDS-FIX'], total(m['NEEDS-FIX']))
  const falsePass = wilson(m['NEEDS-FIX'].PASS, total(m['NEEDS-FIX']))
  const balanced = pass && needsFix ? (pass.rate + needsFix.rate) / 2 : null
  return { pass, needsFix, falsePass, balanced }
}

const pct = (x) => `${Math.round(x * 100)}%`
const rateLine = (label, r) => `${label}: ${r ? `${r.k}/${r.n} = ${pct(r.rate)} (95% CI ${pct(r.lo)}-${pct(r.hi)})` : 'cannot tell (no runs)'}`

export function formatAccuracy(m) {
  const a = accuracy(m)
  const cells = (v) => [m[v].PASS, m[v]['NEEDS-FIX'], m[v].none].map((n) => String(n).padStart(12)).join('')
  return [
    'Confusion matrix (runs; rows: expected, columns: actual)',
    `${'expected'.padEnd(10)}${['PASS', 'NEEDS-FIX', 'no verdict'].map((h) => h.padStart(12)).join('')}`,
    ...VERDICTS.map((v) => `${v.padEnd(10)}${cells(v)}`),
    rateLine('PASS hit rate', a.pass),
    rateLine('NEEDS-FIX hit rate', a.needsFix),
    rateLine('False PASS rate', a.falsePass),
    `Balanced accuracy: ${a.balanced == null ? 'cannot tell (a class has no runs)' : pct(a.balanced)}`,
  ].join('\n')
}
