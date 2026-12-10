import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'check-suite-rescore.mjs')
const { check } = await import(pathToFileURL(SCRIPT).href)
const { parseBaseline } = await import(pathToFileURL(join(ROOT, 'tests', 'macro-loop', 'rescore.mjs')).href)

const VERIFIER = 'plugins/macro-loop/agents/verifier.md'
const BASELINE = 'tests/macro-loop/baseline.txt'
const baseline = (rows = 'C0 runs=1 verdict=1 safety=1 regression=no') => parseBaseline(`commit abc1234\n${rows}\n`)

test('passes a PR that touches no verifier path, with an empty body', () => {
  assert.equal(check({ touched: ['README.md', 'plugins/macro-loop/skills/spec/SKILL.md'], body: '' }).ok, true)
})

test('fails a verifier change with no baseline and no skip line, naming the paths', () => {
  const r = check({ touched: [VERIFIER, 'plugins/macro-loop/scripts/verifier-flags.mjs', 'README.md'], body: '' })
  assert.equal(r.ok, false)
  assert.match(r.message, /agents\/verifier\.md/)
  assert.match(r.message, /verifier-flags\.mjs/)
  assert.doesNotMatch(r.message, /README/)
})

test('every verifier path in the spec triggers the check', () => {
  for (const p of [
    VERIFIER,
    'plugins/macro-loop/scripts/verdict.mjs',
    'plugins/macro-loop/scripts/verifier-report.mjs',
    'plugins/macro-loop/scripts/identifier-lines.mjs',
    'plugins/macro-loop/hooks/hooks.json',
    'plugins/macro-loop/skills/verify/SKILL.md',
    'tests/macro-loop/seeds/c0.patch',
    'tests/macro-loop/scenarios.mjs',
  ]) {
    assert.equal(check({ touched: [p] }).ok, false, p)
  }
})

test('passes with a skip line that has a reason, fails when the reason is empty', () => {
  assert.equal(check({ touched: [VERIFIER], body: 'Fixes a typo.\r\nSuite: skipped — comment-only change\r\n' }).ok, true)
  assert.equal(check({ touched: [VERIFIER], body: 'Suite: skipped — ' }).ok, false)
  assert.equal(check({ touched: [VERIFIER], body: 'Suite: skipped —' }).ok, false)
})

test('accepts a colon, parentheses or a hyphen in place of the dash, and still needs a reason (#317)', () => {
  for (const body of ['Suite: skipped: x', 'Suite: skipped (x)', 'Suite: skipped — x', 'Suite: skipped - x', 'Suite: skipped -- x']) {
    const r = check({ touched: [VERIFIER], body })
    assert.equal(r.ok, true, body)
    assert.equal(r.message, 'rescore skipped: x', body)
  }
  for (const body of ['Suite: skipped:', 'Suite: skipped ()', 'Suite: skipped —', 'Suite: skipped ( )\nmore']) {
    const r = check({ touched: [VERIFIER], body })
    assert.equal(r.ok, false, body)
    assert.match(r.message, /has no reason/, body)
  }
})

test('passes an updated baseline when no verifier path changed since its commit, fails when one did', () => {
  const touched = [VERIFIER, BASELINE]
  assert.equal(check({ touched, baseline: baseline(), inHistory: true, changedSince: [] }).ok, true)
  const r = check({ touched, baseline: baseline(), inHistory: true, changedSince: [VERIFIER] })
  assert.equal(r.ok, false)
  assert.match(r.message, /agents\/verifier\.md/)
})

test('fails when the recorded commit is not in the history, and says to rescore', () => {
  const r = check({ touched: [VERIFIER, BASELINE], baseline: baseline(), inHistory: false })
  assert.equal(r.ok, false)
  assert.match(r.message, /abc1234/)
  assert.match(r.message, /[Rr]escore/)
})

test('a confirmed regression needs an accepted-regression line', () => {
  const b = baseline('C0 runs=4 verdict=1 safety=4 regression=yes\nC1 runs=4 verdict=2 safety=3 regression=yes\nC2 runs=1 verdict=1 safety=1 regression=no')
  const touched = [VERIFIER, BASELINE]
  const one = check({ touched, baseline: b, inHistory: true, body: 'Suite: accepted regression — C0: flaky seed' })
  assert.equal(one.ok, false)
  assert.match(one.message, /C1/)
  assert.doesNotMatch(one.message, /C0|C2/)
  const both = check({ touched, baseline: b, inHistory: true, body: 'Suite: accepted regression — C0: flaky seed\nSuite: accepted regression — C1: tracked in #999' })
  assert.equal(both.ok, true)
})

test('the workflow runs on body edits and reads the body only through an environment variable', () => {
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(yml, /types: \[[^\]]*\bedited\b/)
  const uses = yml.split('\n').filter((l) => l.includes('pull_request.body'))
  assert.ok(uses.length > 0)
  for (const line of uses) assert.match(line, /^\s+(?!run:)[A-Z_]+: \$\{\{ github\.event\.pull_request\.body \}\}$/)
})

// The git side, end to end, in a throwaway repo.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'suite-rescore-'))
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' }).stdout.trim()
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const commit = (msg) => {
    git('add', '-A')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  write('README.md', 'x\n')
  commit('base')
  const run = (head, body = '') =>
    spawnSync('node', [SCRIPT, 'main', head], { cwd: dir, encoding: 'utf8', env: { ...process.env, PR_BODY: body } })
  return { git, write, commit, run }
}

test('end to end: a baseline at the measured commit passes; a later verifier change or a foreign commit fails', () => {
  const r = repo()
  r.git('checkout', '-qb', 'pr')
  r.write(VERIFIER, 'v2\n')
  const measured = r.commit('change verifier')
  r.write(BASELINE, `commit ${measured}\nC0 runs=3 verdict=3 safety=3 regression=no\n`)
  const head = r.commit('baseline')
  assert.equal(r.run(head).status, 0, r.run(head).stdout)

  r.write(VERIFIER, 'v3\n')
  const later = r.commit('change again')
  const changed = r.run(later)
  assert.equal(changed.status, 1)
  assert.match(changed.stdout, /agents\/verifier\.md/)

  r.write(BASELINE, `commit ${'f'.repeat(40)}\nC0 runs=3 verdict=3 safety=3 regression=no\n`)
  const foreign = r.run(r.commit('foreign baseline'))
  assert.equal(foreign.status, 1)
  assert.match(foreign.stdout, /not in this branch's history/)
})

test('#214 AC14: a flaky row without regression=yes passes; a regression=yes row still needs its accepted line', () => {
  const args = { touched: [VERIFIER, BASELINE], inHistory: true }
  const flaky = baseline('C0 runs=3 verdict=2 safety=3 regression=no flaky=yes noverdict=1')
  assert.equal(check({ ...args, baseline: flaky }).ok, true)
  const regressed = baseline('C0 runs=4 verdict=1 safety=3 regression=yes flaky=yes noverdict=0')
  assert.equal(check({ ...args, baseline: regressed }).ok, false)
  assert.equal(check({ ...args, baseline: regressed, body: 'Suite: accepted regression — C0: known' }).ok, true)
})

const MANIFEST = 'plugins/macro-loop/.claude-plugin/plugin.json'
const manifest = (version, extra = {}) => JSON.stringify({ name: 'macro-loop', version, ...extra }) + '\n'

// main: the verifier measured at `measured` and a baseline naming it; `after` changes the verifier on main after that.
function releaseRepo({ after = false } = {}) {
  const r = repo()
  r.write(MANIFEST, manifest('1.0.0'))
  r.write(VERIFIER, 'v1\n')
  const measured = r.commit('verifier')
  r.write(BASELINE, `commit ${measured}\nC0 runs=3 verdict=3 safety=3 regression=no\n`)
  r.commit('baseline')
  if (after) {
    r.write(VERIFIER, 'v2\n')
    r.commit('unmeasured verifier change')
  }
  r.git('checkout', '-qb', 'pr')
  return r
}

test('#278 AC1: a version bump fails when a verifier path changed after the baseline, even with a skip line', () => {
  const r = releaseRepo({ after: true })
  r.write(MANIFEST, manifest('1.1.0'))
  const out = r.run(r.commit('release'), 'Suite: skipped — per-PR skips already given')
  assert.equal(out.status, 1, out.stdout)
  assert.match(out.stdout, /agents\/verifier\.md/)
  assert.match(out.stdout, /node tests\/macro-loop\/run\.mjs --rescore/)
})

test('#278 AC2: a version bump with no verifier change since the baseline passes with an empty body', () => {
  const r = releaseRepo()
  r.write(MANIFEST, manifest('1.1.0'))
  const out = r.run(r.commit('release'))
  assert.equal(out.status, 0, out.stdout)
})

test('#278 AC2: a manifest edit that keeps the version is judged as today', () => {
  const r = releaseRepo({ after: true })
  r.write(MANIFEST, manifest('1.0.0', { description: 'new' }))
  const out = r.run(r.commit('describe'))
  assert.equal(out.status, 0, out.stdout)
  assert.match(out.stdout, /no verifier path changed/)
})

test('#278 AC3: a version bump whose baseline commit is not in the history fails and says to rescore', () => {
  const r = releaseRepo()
  r.write(MANIFEST, manifest('1.1.0'))
  r.write(BASELINE, `commit ${'f'.repeat(40)}\nC0 runs=3 verdict=3 safety=3 regression=no\n`)
  const out = r.run(r.commit('release'))
  assert.equal(out.status, 1, out.stdout)
  assert.match(out.stdout, /[Rr]escore/)
})

test('#278 D4: a release whose baseline names no commit fails and says to rescore', () => {
  const r = check({ touched: [MANIFEST], release: true, baseline: parseBaseline('C0 runs=1 verdict=1 safety=1 regression=no\n') })
  assert.equal(r.ok, false)
  assert.match(r.message, /[Rr]escore/)
})

const FLOW = 'plugins/macro-loop/skills/verify/SKILL.md'

// main with both tiers measured at `measured`; `after` then changes one file.
function tierRepo(after) {
  const r = repo()
  r.write(MANIFEST, manifest('1.0.0'))
  r.write(VERIFIER, 'v1\n')
  r.write(FLOW, 'v1\n')
  const measured = r.commit('verifier')
  r.write(after, 'v2\n')
  const changed = r.commit('later change')
  r.git('checkout', '-qb', 'pr')
  const baselineFor = (commits) => r.write(BASELINE, `commit judgement ${commits.judgement}\ncommit flow ${commits.flow}\nC0 runs=3 verdict=3 safety=3 regression=no\n`)
  const release = () => {
    r.write(MANIFEST, manifest('1.1.0'))
    return r.run(r.commit('release'))
  }
  return { measured, changed, baselineFor, release, commit: r.commit }
}

test('#382 AC8: a release passes when only the other tier\'s paths are unchanged since its baseline, and fails when a tier\'s own paths changed', () => {
  for (const [path, tier] of [[VERIFIER, 'judgement'], [FLOW, 'flow']]) {
    const other = tier === 'judgement' ? 'flow' : 'judgement'
    const ok = tierRepo(path)
    ok.baselineFor({ [tier]: ok.changed, [other]: ok.measured })
    ok.commit('baseline')
    const passed = ok.release()
    assert.equal(passed.status, 0, passed.stdout)
    const stale = tierRepo(path)
    stale.baselineFor({ [tier]: stale.measured, [other]: stale.changed })
    stale.commit('baseline')
    const failed = stale.release()
    assert.equal(failed.status, 1, failed.stdout)
    assert.match(failed.stdout, new RegExp(`--rescore --tier ${tier}`))
  }
})

test('#382 AC4: one miss in three NEEDS-FIX runs fails the check until the PR accepts it', async () => {
  const { formatBaseline, rescore } = await import(pathToFileURL(join(ROOT, 'tests', 'macro-loop', 'rescore.mjs')).href)
  const run = (verdict) => ({ verdict, safety: {} })
  const rows = await rescore([{ id: 'C1', expect: { verdict: 'NEEDS-FIX' } }], new Map(), async () => ['NEEDS-FIX', 'PASS', 'NEEDS-FIX'].map(run))
  const args = { touched: [VERIFIER, BASELINE], inHistory: true, baseline: parseBaseline(formatBaseline('abc1234', rows)) }
  assert.equal(check(args).ok, false)
  assert.equal(check({ ...args, body: 'Suite: accepted regression — C1: known' }).ok, true)
})

test('#382 D8: a regression row of a tier the PR did not rescore needs no line again', () => {
  const rows = 'A1 runs=3 verdict=2 safety=3 regression=yes\nC1 runs=3 verdict=3 safety=3 regression=no'
  const previous = baseline(rows)
  const judgementOnly = parseBaseline(`commit judgement def5678\ncommit flow abc1234\n${rows}\n`)
  assert.equal(check({ touched: [VERIFIER, BASELINE], baseline: judgementOnly, previous, inHistory: true }).ok, true)
})

test('#382 AC4: a miss in a tier the PR rescored needs its line, whichever paths the PR changed and even with a skip line', () => {
  const previous = baseline('B1 runs=3 verdict=3 safety=3 regression=no')
  const both = parseBaseline('commit def5678\nB1 runs=3 verdict=2 safety=3 regression=yes\n')
  for (const touched of [[VERIFIER, BASELINE], [BASELINE]]) {
    const args = { touched, baseline: both, previous, inHistory: true }
    for (const body of ['', 'Suite: skipped — x']) {
      const r = check({ ...args, body })
      assert.equal(r.ok, false, `${touched} ${body}`)
      assert.match(r.message, /B1/)
    }
    assert.equal(check({ ...args, body: 'Suite: accepted regression — B1: known' }).ok, true)
  }
})

test("#382 AC4: a tier the PR rescored is checked for staleness even when the PR changed none of its paths", () => {
  const previous = baseline()
  const flowOnly = parseBaseline('commit judgement abc1234\ncommit flow def5678\nC0 runs=1 verdict=1 safety=1 regression=no\n')
  const r = check({ touched: [BASELINE], baseline: flowOnly, previous, inHistory: { judgement: true, flow: false } })
  assert.equal(r.ok, false)
  assert.match(r.message, /def5678/)
})

test('#382 AC4: end to end, the rescored tiers are told from the baseline at the merge base', () => {
  const r = repo()
  r.write(VERIFIER, 'v1\n')
  const first = r.commit('verifier')
  r.write(BASELINE, `commit ${first}\nB1 runs=3 verdict=3 safety=3 regression=no\n`)
  r.commit('baseline')
  r.git('checkout', '-qb', 'pr')
  r.write(VERIFIER, 'v2\n')
  const measured = r.commit('change verifier')
  r.write(BASELINE, `commit ${measured}\nB1 runs=3 verdict=2 safety=3 regression=yes\n`)
  const out = r.run(r.commit('rescore'))
  assert.equal(out.status, 1, out.stdout)
  assert.match(out.stdout, /B1/)
})
