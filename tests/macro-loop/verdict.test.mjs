import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = join(ROOT, 'plugins/macro-loop/scripts/verdict.mjs')
const HEAD = 'e8c89722a5abdff1a856f819e8a29805bb426896'

const block = (data) => `\n\n\`\`\`macro-loop-report\n${JSON.stringify(data, null, 2)}\n\`\`\`\n`
const met = (id, words, judged = 'ran') => ({ id, words, result: 'met', judged })
const spec = (over = {}) => ({
  axis: 'spec',
  issue: 12,
  head: HEAD,
  spec: SPEC_ID,
  criteria: [met('AC1', 'CSV quoted fields'), met('AC2', 'empty input', 'read')],
  manualChecks: [],
  introducedFailures: [],
  couldNotRun: [],
  scopeCreep: [],
  ...over,
})
const standards = (over = {}) => ({ axis: 'standards', issue: 12, head: HEAD, standardsBroken: [], ...over })
const CLASS = 'a field with a quote is not escaped'
const unmet = (id, words, over = {}) => ({ id, words, result: 'unmet', judged: 'ran', class: CLASS, alsoAt: [], ...over })
const failure = (text, over = {}) => ({ failure: text, class: CLASS, alsoAt: [], ...over })
const broken = (...list) => list.map((standard) => ({ standard }))
const security = (over = {}) => ({ axis: 'security', findings: [], couldNotRun: [], ...over })
const SPEC_PROSE = '| Criterion | Result |\n|---|---|\n| AC1 CSV quoted fields | met |'
const STANDARDS_PROSE = 'No documented standard broken. Possible Mysterious Name: `f` in src/csv.js.'
const SECURITY_PROSE = '# Security review\n\nNo high-confidence vulnerabilities found.'

// A stand-in for `gh`, as in trust.test.mjs: answers each call from a table keyed by its
// arguments, and fails on a call the table does not have.
const STUB = `#!/usr/bin/env node
const fs = require('fs')
const key = process.argv.slice(2).join(' ')
const r = JSON.parse(fs.readFileSync(process.env.GH_STUB, 'utf8'))[key]
if (!r) { process.stderr.write('stub: unexpected call: gh ' + key + '\\n'); process.exit(99) }
if (r.stdout !== undefined) process.stdout.write(typeof r.stdout === 'string' ? r.stdout : JSON.stringify(r.stdout))
if (r.stderr) process.stderr.write(r.stderr)
process.exit(r.code ?? 0)
`
const SPEC_ID = 5976278327
const SPEC_13 = 5976278400
const comment = (id, login, body) => ({ id, user: { login }, body })
const specBody = (...ids) => ['<!-- macro-loop:spec -->', '## Spec', '', '**Acceptance criteria**', ...ids.map((id) => `- [ ] ${id}. something · check: test`)].join('\n')
const issueComments = (n, list) => ({ [`api --paginate --slurp repos/{owner}/{repo}/issues/${n}/comments`]: { stdout: [list] } })
// The open PRs of the branch 12-csv, each with the body given; the first is PR 7.
const openPrs = (...bodies) => ({ 'api repos/{owner}/{repo}/pulls?head={owner}:12-csv&state=open': { stdout: bodies.map((body, k) => ({ number: 7 + k, body })) } })
// Carol runs verify; the repo belongs to the User carol. #12's spec has AC1 and AC2, #13's AC1.
const GH = (over = {}) => ({
  'api user': { stdout: { login: 'carol' } },
  'api repos/{owner}/{repo}': { stdout: { owner: { login: 'carol', type: 'User' }, default_branch: 'main' } },
  'api repos/{owner}/{repo}/contents/.github/macro-loop.json': { stderr: 'gh: Not Found (HTTP 404)\n', code: 1 },
  ...issueComments(12, [comment(SPEC_ID, 'carol', specBody('AC1', 'AC2'))]),
  ...issueComments(13, [comment(SPEC_13, 'carol', specBody('AC1'))]),
  ...openPrs(),
  ...issueComments(7, []),
  ...over,
})

const AC1_AC3 = GH(issueComments(12, [comment(SPEC_ID, 'carol', specBody('AC1', 'AC3'))]))

function ghEnv(gh) {
  const tmp = mkdtempSync(join(tmpdir(), 'gh-'))
  mkdirSync(join(tmp, 'bin'))
  writeFileSync(join(tmp, 'bin', 'gh'), STUB)
  chmodSync(join(tmp, 'bin', 'gh'), 0o755)
  writeFileSync(join(tmp, 'stub.json'), JSON.stringify(gh))
  // GITHUB_ACTIONS off: under Actions trust.mjs trusts the list only (ADR-0021), and these stubs answer /user.
  return { ...process.env, GITHUB_ACTIONS: '', PATH: `${join(tmp, 'bin')}:${dirname(process.execPath)}`, GH_STUB: join(tmp, 'stub.json') }
}

// Runs the script on report files written to a temp directory. On success `stdout` holds the
// comment from the file the script printed, and `printed` what it printed.
function run(reports, args = ['--round', '1', '--head', HEAD, '--branch', '12-csv'], gh = GH()) {
  const dir = mkdtempSync(join(tmpdir(), 'verdict-'))
  const files = reports.map((text, k) => {
    const file = join(dir, `report-${k}.md`)
    writeFileSync(file, text)
    return file
  })
  const reportsDir = join(dir, 'reports')
  const r = spawnSync(process.execPath, [SCRIPT, ...args, ...files], { encoding: 'utf8', env: { ...ghEnv(gh), MACRO_LOOP_REPORTS: reportsDir } })
  if (r.status !== 0) return r
  return { ...r, printed: r.stdout, reportsDir, stdout: readFileSync(r.stdout.split('\n')[0], 'utf8') }
}

const ok = (s = spec(), st = standards()) => [SPEC_PROSE + block(s), STANDARDS_PROSE + block(st)]

test('PASS: the marker with round and head, the heading, the counts line, then the opening paragraph', () => {
  const r = run(ok())
  assert.equal(r.status, 0, r.stderr)
  const lines = r.stdout.split('\n')
  assert.deepEqual(lines.slice(0, 5), [
    `<!-- macro-loop:verify round=1 sha=${HEAD} -->`,
    '## Verify: PASS (1 of 2 criteria ran, round 1 of 3)',
    '**Criteria:** 1 ran, 1 read, 0 manual',
    '',
    'This PR can merge. Read this verdict, mark the draft "Ready for review", then merge. Nothing to decide first.',
  ])
  assert.match(r.stdout, /\nNo manual checks\n/)
  assert.match(r.stdout, /\*\*Judged against:\*\* the spec comment on #12\n\n### Spec\n\n\| Criterion/)
  assert.ok(r.stdout.includes(`### Standards\n\n${STANDARDS_PROSE}\n`))
  assert.ok(!r.stdout.includes('macro-loop-report'), 'the data blocks are not posted')
})

test('NEEDS-FIX: an unmet criterion is listed by its ID and words, with the next step', () => {
  const r = run(ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')] })))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: NEEDS-FIX \(round 1 of 3\)$/m)
  assert.match(r.stdout, /^- AC2 empty input: unmet\. /m)
  assert.doesNotMatch(r.stdout, /^- AC1/m)
  assert.match(r.stdout, /run `\/macro-loop:implement 12-csv`/)
})

test('NEEDS-FIX: an introduced failure alone fails the verdict; in round 3 a person decides', () => {
  const r = run(ok(spec({ introducedFailures: [failure('npm test: csv.test.js "quotes" fails only on the head')] })), ['--round', '3', '--head', HEAD, '--branch', '12-csv'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: NEEDS-FIX \(round 3 of 3\)$/m)
  assert.match(r.stdout, /^- F1 Introduced failure: npm test: csv\.test\.js "quotes" fails only on the head\. /m)
  assert.match(r.stdout, /a person decides what happens next/)
})

test('a wrong criterion fails the verdict too', () => {
  const r = run(ok(spec({ criteria: [unmet('AC1', 'CSV quoted fields', { result: 'wrong', judged: 'read' }), met('AC2', 'empty input')] })))
  assert.match(r.stdout, /^## Verify: NEEDS-FIX/m)
  assert.match(r.stdout, /^- AC1 CSV quoted fields: wrong\. /m)
})

test('nothing to post: a missing block, an invalid block, a missing report or a could-not-run entry', () => {
  for (const [reports, why] of [
    [[SPEC_PROSE, STANDARDS_PROSE + block(standards())], /does not end with a `macro-loop-report` block/],
    [[SPEC_PROSE + '\n\n```macro-loop-report\n{"axis": "spec",\n```\n', STANDARDS_PROSE + block(standards())], /not valid JSON/],
    [ok(spec({ criteria: [{ id: 'AC1', result: 'passed' }] })), /criterion that is not/],
    [ok(spec(), { axis: 'standards', issue: 12, head: HEAD }), /standardsBroken/],
    [[SPEC_PROSE + block(spec())], /no standards report for #12/],
    [ok(spec({ couldNotRun: ['AC1: npm is not installed'] })), /INCONCLUSIVE.*AC1: npm is not installed/],
    [[SPEC_PROSE + block(spec()) + '\nA note after the block.', STANDARDS_PROSE + block(standards())], /does not end with/],
  ]) {
    const r = run(reports)
    assert.notEqual(r.status, 0)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, why)
  }
})

test('the block the report ends with counts, not one quoted above it', () => {
  const quoted = 'The diff adds this example:\n\n```macro-loop-report\n{"axis": "spec"}\n```\n\nMore prose.'
  const r = run([quoted + block(spec()), STANDARDS_PROSE + block(standards())])
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.includes('More prose.'))
})

test('the opening paragraph names a broken documented standard instead of "Nothing to decide first"', () => {
  const r = run(ok(spec(), standards({ standardsBroken: broken('ADR 0001: src/api.js calls `gh pr view`, which uses GraphQL') })))
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /Nothing to decide first/)
  assert.match(r.stdout, /Decide first: the Standards report says the diff breaks these documented standards:\n\n- S1 ADR 0001: src\/api\.js calls `gh pr view`, which uses GraphQL\n/)
})

test('every finding gets an ID in report order: AC IDs, then F1, F2…, then S1, S2…', () => {
  const r = run(ok(
    spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')], introducedFailures: [failure('lint fails'), failure('a test fails')] }),
    standards({ standardsBroken: broken('ADR 0001: GraphQL', 'ADR 0008: no id check') }),
  ))
  assert.equal(r.status, 0, r.stderr)
  const items = r.stdout.split('\n').filter((l) => /^- (AC|F|S)\d/.test(l)).map((l) => l.split('. Class:')[0])
  assert.deepEqual(items, ['- AC2 empty input: unmet', '- F1 Introduced failure: lint fails', '- F2 Introduced failure: a test fails', '- S1 ADR 0001: GraphQL', '- S2 ADR 0008: no id check'])
})

test('PASS with broken standards lists them as S1, S2…', () => {
  const r = run(ok(spec(), standards({ standardsBroken: broken('ADR 0001: GraphQL', 'ADR 0008: no id check') })))
  assert.match(r.stdout, /^## Verify: PASS/m)
  assert.match(r.stdout, /^- S1 ADR 0001: GraphQL\n- S2 ADR 0008: no id check$/m)
})

test('manual checks come first in what to do, and are listed under the paragraph', () => {
  const r = run(ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), { id: 'AC3', words: 'signed build', result: 'manual', judged: 'manual' }], manualChecks: ['AC3 signed build: open the app on macOS; needs a signed build'] })), undefined, AC1_AC3)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^\*\*Criteria:\*\* 1 ran, 0 read, 1 manual$/m)
  assert.match(r.stdout, /This PR can merge\. Do the manual checks below, read this verdict/)
  assert.match(r.stdout, /^- AC3 signed build: open the app on macOS; needs a signed build$/m)
  assert.doesNotMatch(r.stdout, /No manual checks/)
})

test('no spec: judged against the Issue body', () => {
  const r = run(ok(spec({ spec: null })), undefined, GH(issueComments(12, [])))
  assert.match(r.stdout, /\*\*Judged against:\*\* no spec; judged against the Issue body/)
})

test('a PR that closes two Issues: one heading for the PR, one section per Issue', () => {
  const r = run([...ok(), 'B' + block(spec({ issue: 13, spec: SPEC_13, criteria: [unmet('AC1', 'dots to dashes')] })), 'C' + block(standards({ issue: 13 }))])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: NEEDS-FIX \(round 1 of 3\)$/m)
  assert.match(r.stdout, /^- #13 AC1 dots to dashes: unmet\. /m)
  assert.match(r.stdout, /^## #12: PASS$/m)
  assert.match(r.stdout, /^## #13: NEEDS-FIX$/m)
})

const refused = (reports, why) => {
  const r = run(reports)
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, why)
}

test('AC1 (#198): an unmet or wrong criterion without `class` or `alsoAt` posts nothing and names the field', () => {
  for (const result of ['unmet', 'wrong']) {
    const c = unmet('AC2', 'empty input', { result })
    refused(ok(spec({ criteria: [{ ...c, class: undefined }] })), new RegExp(`${result} criterion AC2 without \`class\``))
    refused(ok(spec({ criteria: [{ ...c, class: ' ' }] })), /without `class`/)
    refused(ok(spec({ criteria: [{ ...c, alsoAt: undefined }] })), new RegExp(`${result} criterion AC2 without \`alsoAt\``))
    refused(ok(spec({ criteria: [{ ...c, alsoAt: 'src/csv.js:3' }] })), /without `alsoAt`/)
  }
})

test('AC2 (#198): an introduced failure that is a string, or lacks `failure`, `class` or `alsoAt`, posts nothing', () => {
  refused(ok(spec({ introducedFailures: ['lint fails'] })), /introduced failure that is not \{failure, class, alsoAt\}/)
  refused(ok(spec({ introducedFailures: [{ class: CLASS, alsoAt: [] }] })), /introduced failure that is not/)
  refused(ok(spec({ introducedFailures: [failure('lint fails', { class: undefined })] })), /an introduced failure without `class`/)
  refused(ok(spec({ introducedFailures: [failure('lint fails', { alsoAt: undefined })] })), /an introduced failure without `alsoAt`/)
  refused(ok(spec({ introducedFailures: 'none' })), /needs `introducedFailures`/)
})

test('AC3 (#198): a met or manual criterion without `class` or `alsoAt` is accepted (guards existing behavior)', () => {
  const r = run(ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), { id: 'AC3', words: 'signed build', result: 'manual', judged: 'manual' }], manualChecks: ['AC3 signed build: open it'] })), undefined, AC1_AC3)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: PASS/m)
})

test('AC4 (#198): each unmet or wrong criterion and introduced failure shows its class and other places, or that there is none', () => {
  const r = run(ok(spec({
    criteria: [unmet('AC1', 'CSV quoted fields', { alsoAt: ['src/csv.js:40', 'src/tsv.js:12'] }), unmet('AC2', 'empty input', { result: 'wrong', class: 'an empty list is read as null' })],
    introducedFailures: [failure('npm test: csv.test.js fails', { class: 'a test imports a removed export', alsoAt: ['test/tsv.test.js:2'] })],
  })))
  assert.equal(r.status, 0, r.stderr)
  const items = r.stdout.split('\n').filter((l) => /^- (AC|F)\d/.test(l))
  assert.deepEqual(items, [
    `- AC1 CSV quoted fields: unmet. Class: ${CLASS}; also at src/csv.js:40, src/tsv.js:12`,
    '- AC2 empty input: wrong. Class: an empty list is read as null; no other place in the diff',
    '- F1 Introduced failure: npm test: csv.test.js fails. Class: a test imports a removed export; also at test/tsv.test.js:2',
  ])
})

test('AC5 and AC6 (#198): an answered finding is one line linking its answer, without class or places, and still fails the verdict', () => {
  for (const s of [
    spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input', { answered: 6631, alsoAt: ['src/csv.js:9'] })] }),
    spec({ introducedFailures: [failure('lint fails', { answered: 6631 })] }),
  ]) {
    const r = run(ok(s))
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /^## Verify: NEEDS-FIX/m)
    const [item] = r.stdout.split('\n').filter((l) => /^- (AC|F)\d/.test(l))
    assert.match(item, /^- (AC2 empty input: unmet|F1 Introduced failure: lint fails), already answered \(\[the answer\]\(#issuecomment-6631\)\)$/)
  }
  refused(ok(spec({ criteria: [unmet('AC2', 'empty input', { answered: 'yes' })] })), /`answered` is not a comment id/)
})

test('AC7 (#198): an answered broken standard is not under "Decide first", and is shown as answered with its link', () => {
  const r = run(ok(spec(), standards({ standardsBroken: [{ standard: 'ADR 0001: GraphQL', answered: 6640 }, { standard: 'ADR 0008: no id check' }] })))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Decide first: the Standards report says the diff breaks these documented standards:\n\n- S2 ADR 0008: no id check\n\nStandards findings already answered:\n\n- S1 ADR 0001: GraphQL, already answered \(\[the answer\]\(#issuecomment-6640\)\)\n/)
  const only = run(ok(spec(), standards({ standardsBroken: [{ standard: 'ADR 0001: GraphQL', answered: 6640 }] })))
  assert.match(only.stdout, /Nothing to decide first\.\n\nStandards findings already answered:\n\n- S1 ADR 0001: GraphQL, already answered/)
  refused(ok(spec(), standards({ standardsBroken: ['ADR 0001: GraphQL'] })), /broken standard that is not \{standard, answered\?\}/)
})

test('bad arguments print nothing to post', () => {
  for (const args of [[], ['--round', '0', '--head', HEAD, '--branch', 'b'], ['--round', '1', '--head', 'HEAD', '--branch', 'b'], ['--round', '1', '--head', HEAD]]) {
    const r = run(ok(), args)
    assert.notEqual(r.status, 0)
    assert.equal(r.stdout, '')
  }
})

// Reports saved as verifier-report.mjs saves them, in a reports directory of the test's own.
function runAgents(saved, ids) {
  const reports = mkdtempSync(join(tmpdir(), 'reports-'))
  for (const [id, text] of Object.entries(saved)) writeFileSync(join(reports, `${id}.md`), text)
  const args = ['--round', '1', '--head', HEAD, '--branch', '12-csv', ...ids.flatMap((id) => ['--agent', id])]
  return { ...spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...ghEnv(GH()), MACRO_LOOP_REPORTS: reports } }), reports }
}

test('--agent <id> reads the saved reports, writes the same comment as from files beside them, and prints only its path and heading', () => {
  const [specReport, standardsReport] = ok()
  const byAgent = runAgents({ aspec1: specReport, astd2: standardsReport }, ['aspec1', 'astd2'])
  assert.equal(byAgent.status, 0, byAgent.stderr)
  const out = join(byAgent.reports, `verdict-${HEAD}.md`)
  const comment = run(ok()).stdout
  assert.equal(readFileSync(out, 'utf8'), comment)
  assert.equal(byAgent.stdout, `${out}\n${comment.split('\n').slice(1, 3).join('\n')}\n`)
  assert.match(byAgent.stdout, /^.+\n## Verify: PASS \(1 of 2 criteria ran, round 1 of 3\)\n\*\*Criteria:\*\*/)
})

test('#315 AC1: from report files, it writes the comment to verdict-<head>.md in the reports directory and prints that path and the heading', () => {
  const r = run(ok())
  assert.equal(r.status, 0, r.stderr)
  const out = join(r.reportsDir, `verdict-${HEAD}.md`)
  assert.equal(r.printed, `${out}\n${r.stdout.split('\n').slice(1, 3).join('\n')}\n`)
  assert.match(r.stdout, /^<!-- macro-loop:verify round=1 /)
})

test('--agent <id> with no saved report prints nothing to post and names the id', () => {
  const [specReport] = ok()
  const r = runAgents({ aspec1: specReport }, ['aspec1', 'amissing9'])
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, /no saved report for verifier amissing9/)
})

// Runs the script with --issue over a reports directory; a later entry in `saved` was saved later.
const OTHER = 'a'.repeat(40)
// The first is saved at SINCE exactly; `since: null` leaves the option out.
const SINCE = '1970-01-01T00:16:40.000Z'
function runIssues(saved, issues = [12], gh = GH(), head = HEAD, since = SINCE) {
  const reports = mkdtempSync(join(tmpdir(), 'reports-'))
  saved.forEach((text, k) => {
    const file = join(reports, `a${saved.length - k}f.md`)
    writeFileSync(file, text)
    utimesSync(file, 1000 + k, 1000 + k)
  })
  const args = ['--round', '1', '--head', head, '--branch', '12-csv', ...issues.flatMap((n) => ['--issue', String(n)]), ...(since === null ? [] : ['--since', since])]
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...ghEnv(gh), MACRO_LOOP_REPORTS: reports } })
  return r.status === 0 ? { ...r, comment: readFileSync(r.stdout.split('\n')[0], 'utf8') } : r
}
const nothingPosted = (r, ...patterns) => {
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  for (const p of patterns) assert.match(r.stderr, p)
}

test('#420 AC2: --issue writes the same comment from the saved reports as --agent does', () => {
  const [specReport, standardsReport] = ok()
  const byAgent = runAgents({ aspec1: specReport, astd2: standardsReport }, ['aspec1', 'astd2'])
  const expected = readFileSync(byAgent.stdout.split('\n')[0], 'utf8')
  for (const saved of [ok(), ok().reverse()]) {
    const r = runIssues(saved)
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.comment, expected)
    assert.equal(r.stdout.split('\n').slice(1).join('\n'), byAgent.stdout.split('\n').slice(1).join('\n'))
  }
  const short = runIssues(ok(), [12], GH(), HEAD.slice(0, 12))
  assert.equal(short.status, 0, short.stderr)
})

test('#420 AC2: --issue twice covers a PR that closes two Issues', () => {
  const two = [...ok(), ...ok(spec({ issue: 13, spec: SPEC_13, criteria: [met('AC1', 'TSV')] }), standards({ issue: 13 }))]
  const r = runIssues(two, [12, 13])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.comment, run(two).stdout)
})

test('#420 AC3: reports of another Issue, another head, with no head or unreadable are not used; the newest match is', () => {
  const bad = (over) => ok(spec({ criteria: [unmet('AC1', 'CSV quoted fields'), met('AC2', 'empty input')], ...over }), standards({ standardsBroken: broken('docs/x.md: no'), ...over }))
  const others = [...bad({ issue: 13 }), ...bad({ head: OTHER }), ...bad({ head: undefined }), ...bad({ head: [HEAD] }), 'no block', SPEC_PROSE + '\n\n```macro-loop-report\n{"axis": "spec",\n```\n', SECURITY_PROSE + block(security())]
  const r = runIssues([...bad(), ...ok(), ...others])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.comment, run(ok()).stdout)
  assert.match(runIssues([...ok(), ...bad()]).comment, /^## Verify: NEEDS-FIX/m)
})

test('#420 AC3: the newest match counts when it is invalid too: no older report stands in for it', () => {
  nothingPosted(runIssues([...ok(), SPEC_PROSE + block(spec({ criteria: 'none' }))]), /criteria/)
})

test('#420 AC4: a report whose head is missing or another commit posts nothing and is named', () => {
  for (const head of [undefined, null, 'main', [HEAD], OTHER]) {
    for (const [s, st, id] of [[spec({ head }), standards(), 'aspec1'], [spec(), standards({ head }), 'astd2']]) {
      const [specReport, standardsReport] = ok(s, st)
      nothingPosted(runAgents({ aspec1: specReport, astd2: standardsReport }, ['aspec1', 'astd2']), new RegExp(id), /head/)
    }
  }
})

test('#420 AC6: an axis with no matching report posts nothing, names the Issue and the axis, and says to restart', () => {
  const [specReport, standardsReport] = ok()
  const restart = /[Rr]estart Claude Code.*verify again/
  nothingPosted(runIssues([specReport]), /INCONCLUSIVE/, /standards/, /#12/, restart)
  nothingPosted(runIssues([standardsReport]), /INCONCLUSIVE/, /spec/, /#12/, restart)
  nothingPosted(runIssues([]), /INCONCLUSIVE/, /#12/, restart)
  nothingPosted(runIssues(ok(), [12, 13]), /#13/, restart)
  const ui = GH(issueComments(12, [comment(SPEC_ID, 'carol', specBody('AC1', 'AC2').replace('## Spec', '## Spec\n\nUI: yes'))]))
  nothingPosted(runIssues(ok(), [12], ui), /INCONCLUSIVE/, /design/, /#12/, restart)
})

test('#420: a bad --issue, or a reports directory that does not exist, posts nothing', () => {
  nothingPosted(runIssues(ok(), ['x']), /--issue takes/)
  const r = spawnSync(process.execPath, [SCRIPT, '--round', '1', '--head', HEAD, '--branch', '12-csv', '--issue', '12', '--since', SINCE], { encoding: 'utf8', env: { ...ghEnv(GH()), MACRO_LOOP_REPORTS: join(tmpdir(), 'no-such-dir-420') } })
  nothingPosted(r, /#12/, /[Rr]estart Claude Code/)
})

test('#426 AC1: a report saved before --since never stands in for a newer one that cannot be used', () => {
  const [specReport, standardsReport] = ok()
  const at = (s) => new Date(s * 1000).toISOString()
  const broken = SPEC_PROSE + '\n\n```macro-loop-report\n{"axis": "spec",\n```\n'
  const noHead = SPEC_PROSE + block(spec({ head: undefined }))
  // The two valid reports are saved at 1000 and 1001 seconds, the rest from 1002 on.
  for (const newer of [[standardsReport], [standardsReport, broken], [standardsReport, noHead]])
    nothingPosted(runIssues([specReport, standardsReport, ...newer], [12], GH(), HEAD, at(1002)), /INCONCLUSIVE/, /no saved spec report for #12/)
})

test('#426 AC2: reports saved at or after --since give the comment --agent gives', () => {
  const [specReport, standardsReport] = ok()
  const byAgent = runAgents({ aspec1: specReport, astd2: standardsReport }, ['aspec1', 'astd2'])
  const old = ok(spec({ criteria: [unmet('AC1', 'CSV quoted fields'), met('AC2', 'empty input')] }))
  const r = runIssues([...old, specReport, standardsReport], [12], GH(), HEAD, '1970-01-01T00:16:42.000Z')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.comment, readFileSync(byAgent.stdout.split('\n')[0], 'utf8'))
})

test('#426 AC2: --issue without a --since that is a time posts nothing and names the option', () => {
  for (const since of [null, '', 'yesterday', '1000', '2026-12-19', '2026-13-40T00:00:00.000Z']) nothingPosted(runIssues(ok(), [12], GH(), HEAD, since), /--since/)
})

test("#420 AC1: the verifier's instructions ask for the head in every axis's block", () => {
  const text = readFileSync(join(ROOT, 'plugins/macro-loop/agents/verifier.md'), 'utf8')
  const blocks = [...text.matchAll(/^```macro-loop-report\n([\s\S]*?)\n```$/gm)].map((m) => JSON.parse(m[1]))
  assert.deepEqual(blocks.map((b) => b.axis), ['spec', 'standards', 'design'])
  for (const b of blocks) assert.equal(b.head, '<Head>', b.axis)
  assert.match(text, /^- `issue`: .*`head`: the sha from `Head`, in full\./m)
})

const SQL = 'src/db.js:14 builds a SQL query from the request body (SQL injection)'

const AFTER_PASS = /### Security\n\nThe security review runs after a PASS, in the background, and posts its findings as a comment of its own on this PR\./

test('#343 AC1: spec and standards reports alone give a PASS or a NEEDS-FIX that says the security review runs after a PASS', () => {
  const pass = run(ok())
  assert.equal(pass.status, 0, pass.stderr)
  assert.match(pass.stdout, /^## Verify: PASS /m)
  assert.match(pass.stdout, AFTER_PASS)
  const fix = run(ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')] })))
  assert.equal(fix.status, 0, fix.stderr)
  assert.match(fix.stdout, /^## Verify: NEEDS-FIX /m)
  assert.match(fix.stdout, AFTER_PASS)
  assert.doesNotMatch(pass.stdout, /waitBeforeMerge/)
})

test('#343: a security report given to the verdict posts nothing', () => {
  refused([...ok(), SECURITY_PROSE + block(security())], /takes no security report/)
})

test('#343: with security.waitBeforeMerge on, the verdict says to wait for the security comment', () => {
  const config = { content: Buffer.from(JSON.stringify({ security: { waitBeforeMerge: true } })).toString('base64') }
  const r = run(ok(), undefined, GH({ 'api repos/{owner}/{repo}/contents/.github/macro-loop.json': { stdout: config } }))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /`security\.waitBeforeMerge` is on: wait for that comment before you merge\./)
})

// Runs --security on one report file; no gh call is made.
function runSecurity(reports, head = HEAD) {
  const dir = mkdtempSync(join(tmpdir(), 'security-'))
  const files = reports.map((text, k) => {
    const file = join(dir, `report-${k}.md`)
    writeFileSync(file, text)
    return file
  })
  const r = spawnSync(process.execPath, [SCRIPT, '--security', '--head', head, ...files], { encoding: 'utf8', env: { ...ghEnv({}), MACRO_LOOP_REPORTS: join(dir, 'reports') } })
  if (r.status !== 0) return r
  return { ...r, printed: r.stdout, out: join(dir, 'reports', `security-${head}.md`), stdout: readFileSync(r.stdout.split('\n')[0], 'utf8') }
}

test('#343: --security writes the security comment with its marker, the findings and what to do, to security-<head>.md', () => {
  const r = runSecurity([SECURITY_PROSE + block(security({ findings: [SQL] }))])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.printed, `${r.out}\n## Security review: 1 finding\n`)
  assert.equal(r.stdout.split('\n')[0], `<!-- macro-loop:security sha=${HEAD} -->`)
  assert.match(r.stdout, /Fix each finding you accept: on this PR before it merges, or in a new PR after\. They never change the verdict\.\n\n- src\/db\.js:14 /)
  assert.ok(r.stdout.includes(SECURITY_PROSE))
  assert.ok(!r.stdout.includes('macro-loop-report'))
})

test('#343: --security says "no findings", or that it did not run and why', () => {
  const none = runSecurity([SECURITY_PROSE + block(security())])
  assert.equal(none.status, 0, none.stderr)
  assert.match(none.stdout, /^## Security review: no findings\n\nNo findings\. Nothing to do\./m)
  const skipped = runSecurity([SECURITY_PROSE + block(security({ couldNotRun: ['base origin/release is not the default branch'] }))])
  assert.equal(skipped.status, 0, skipped.stderr)
  assert.match(skipped.stdout, /^## Security review: did not run\n\nSecurity did not run: base origin\/release is not the default branch\./m)
})

test('#343: --security takes one valid security report, or posts nothing', () => {
  for (const [reports, why] of [
    [[SECURITY_PROSE], /does not end with a `macro-loop-report` block/],
    [[SECURITY_PROSE + block({ axis: 'security', findings: [] })], /couldNotRun/],
    [[SECURITY_PROSE + block(security()), SECURITY_PROSE + block(security())], /one report, not 2/],
    [[SPEC_PROSE + block(spec())], /not a spec report/],
  ]) {
    const r = runSecurity(reports)
    assert.notEqual(r.status, 0)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, why)
  }
})

const opening = (stdout) => stdout.split('\n')[4]
const READ_ONLY = spec({ criteria: [met('AC1', 'CSV quoted fields', 'read'), { id: 'AC2', words: 'empty input', result: 'manual', judged: 'manual' }], manualChecks: ['AC2 empty input: try it'] })

test('#283 AC1: a PASS heading says how many criteria ran; the Criteria line under it is unchanged', () => {
  const r = run(ok(spec({ criteria: [met('AC1', 'a'), met('AC2', 'b', 'read'), met('AC3', 'c')] })), undefined, GH(issueComments(12, [comment(SPEC_ID, 'carol', specBody('AC1', 'AC2', 'AC3'))])))
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.stdout.split('\n').slice(1, 3), ['## Verify: PASS (2 of 3 criteria ran, round 1 of 3)', '**Criteria:** 2 ran, 1 read, 0 manual'])
})

test('#283 AC2: for a PR closing two Issues, k and n count the criteria of both', () => {
  const r = run([...ok(), 'B' + block(spec({ issue: 13, spec: SPEC_13, criteria: [met('AC1', 'dots to dashes')] })), 'C' + block(standards({ issue: 13 }))])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: PASS \(2 of 3 criteria ran, round 1 of 3\)$/m)
})

test('#283 AC3: a NEEDS-FIX heading keeps (round r of 3) (guards existing behavior)', () => {
  const r = run(ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')] })), ['--round', '2', '--head', HEAD, '--branch', '12-csv'])
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: NEEDS-FIX \(round 2 of 3\)$/m)
})

test('#283 AC6: a PASS where no criterion ran tells you to read the criteria, not that it can merge', () => {
  const r = run(ok(READ_ONLY))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: PASS \(0 of 2 criteria ran, round 1 of 3\)$/m)
  assert.doesNotMatch(r.stdout, /This PR can merge/)
  assert.match(opening(r.stdout), /^Read the criteria before you merge: /)
  assert.match(opening(r.stdout), /Do the manual checks below/)
})

test('#283 AC8: a criterion run still opens with "This PR can merge" (guards existing behavior)', () => {
  const r = run(ok())
  assert.equal(r.status, 0, r.stderr)
  assert.match(opening(r.stdout), /^This PR can merge\. /)
})

test('#283 AC9: a risky PASS opening still carries "Decide first" or "Nothing to decide first."', () => {
  assert.match(opening(run(ok(READ_ONLY, standards({ standardsBroken: broken('ADR 0001: GraphQL') }))).stdout), /^Read the criteria before you merge: .* Decide first: the Standards report/)
  assert.match(opening(run(ok(READ_ONLY)).stdout), /^Read the criteria before you merge: .* Nothing to decide first\.$/)
})

test('#197 AC7: a PR that closes two Issues has one Security section, above the Issues', () => {
  const r = run([...ok(), 'B' + block(spec({ issue: 13, spec: SPEC_13 })), 'C' + block(standards({ issue: 13 }))])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.match(/^### Security$/gm).length, 1)
  assert.ok(r.stdout.indexOf('### Security') < r.stdout.indexOf('## #12: PASS'))
})

const CREEP = 'src/trust.js:8 adds `bot` to `trusted`, which the spec did not ask for'
const CREEP_HEAD = 'Decide first: the Spec report found behavior the spec did not ask for:'

test('#254 AC1: a scope creep item opens "Decide first", on a PASS and on a NEEDS-FIX', () => {
  for (const s of [spec({ scopeCreep: [CREEP] }), spec({ scopeCreep: [CREEP], criteria: [unmet('AC1', 'CSV quoted fields'), met('AC2', 'empty input', 'read')] })]) {
    const r = run(ok(s))
    assert.equal(r.status, 0, r.stderr)
    assert.ok(r.stdout.includes(`${CREEP_HEAD}\n\n- ${CREEP}\n`), r.stdout)
  }
})

test('#254 AC2: scope creep never changes the result', () => {
  for (const s of [spec(), spec({ criteria: [unmet('AC1', 'CSV quoted fields'), met('AC2', 'empty input', 'read')] })]) {
    const heading = (out) => out.split('\n')[1]
    const creep = run(ok({ ...s, scopeCreep: [CREEP] })).stdout
    assert.ok(creep.includes(`- ${CREEP}\n`), 'the item is reported')
    assert.equal(heading(creep), heading(run(ok(s)).stdout))
  }
})

test('#254 AC3: "Decide first" lists scope creep, then Standards', () => {
  const r = run(ok(spec({ scopeCreep: [CREEP] }), standards({ standardsBroken: broken('ADR 0001: GraphQL') })))
  assert.equal(r.status, 0, r.stderr)
  const creep = r.stdout.indexOf(`${CREEP_HEAD}\n\n- ${CREEP}`)
  const std = r.stdout.indexOf('The Standards report says the diff breaks these documented standards:\n\n- S1 ADR 0001')
  assert.ok(creep >= 0 && std > creep, r.stdout)
})

test('#254: on a PR that closes two Issues, each scope creep item carries its Issue number', () => {
  const r = run([...ok(spec({ scopeCreep: [CREEP] })), 'B' + block(spec({ issue: 13, spec: SPEC_13 })), 'C' + block(standards({ issue: 13 }))])
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.includes(`${CREEP_HEAD}\n\n- #12 ${CREEP}\n`), r.stdout)
})

test('#254 AC4: a spec block without `scopeCreep`, or with one that is not a list of non-empty strings, posts nothing', () => {
  for (const scopeCreep of [undefined, 'none', [''], [' '], [3], [{ behavior: 'x' }]]) refused(ok(spec({ scopeCreep })), /scopeCreep/)
})

const refusedBy = (reports, gh, why) => {
  const r = run(reports, undefined, gh)
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, why)
}

test('#252 AC1: `criteria: []` against a spec with AC1 and AC2 posts nothing and names both', () => {
  refusedBy(ok(spec({ criteria: [] })), GH(), /INCONCLUSIVE: the spec report for #12 does not judge AC1, AC2 of spec comment 5976278327/)
})

test('#252 AC2: a report that leaves out AC2 posts nothing and names AC2', () => {
  refusedBy(ok(spec({ criteria: [met('AC1', 'CSV quoted fields')] })), GH(), /does not judge AC2 of/)
})

test('#252 AC3: a report whose `spec` is null or another comment posts nothing and names the trusted spec', () => {
  for (const other of [null, 6000000001]) refusedBy(ok(spec({ spec: other })), GH(), new RegExp(`names spec ${other}, not #12's trusted spec comment 5976278327`))
  // A spec marker from an untrusted login is not the spec, whatever the report says.
  const untrusted = GH(issueComments(12, [comment(SPEC_ID, 'mallory', specBody('AC1', 'AC2'))]))
  refusedBy(ok(), untrusted, /names spec 5976278327, but #12 has no trusted spec/)
})

test('#252 AC4: no trusted spec: no criterion posts nothing; one met criterion is a PASS judged against the Issue body', () => {
  const none = GH(issueComments(12, []))
  refusedBy(ok(spec({ spec: null, criteria: [] })), none, /#12 has no trusted spec, and the spec report judges no criterion/)
  const r = run(ok(spec({ spec: null, criteria: [met('AC1', 'CSV quoted fields')] })), undefined, none)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: PASS/m)
  assert.match(r.stdout, /\*\*Judged against:\*\* no spec; judged against the Issue body/)
})

test('#252 AC5: full coverage gives the same comment as before, per Issue on a two-Issue PR; a failing gh call posts nothing', async () => {
  const { verdict, parseReport } = await import(SCRIPT)
  const args = { round: 1, head: HEAD, branch: '12-csv' }
  for (const reports of [
    ok(),
    ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')] })),
    [...ok(), 'B' + block(spec({ issue: 13, spec: SPEC_13, criteria: [unmet('AC1', 'dots to dashes')] })), 'C' + block(standards({ issue: 13 }))],
  ]) {
    const r = run(reports)
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout, verdict({ ...args, reports: reports.map((t, k) => parseReport(t, `r${k}`)) }))
  }
  // #13's report names #12's spec, not its own.
  const crossed = [...ok(), 'B' + block(spec({ issue: 13, spec: SPEC_ID })), 'C' + block(standards({ issue: 13 }))]
  refusedBy(crossed, GH(), /#13 names spec 5976278327, not #13's trusted spec comment 5976278400/)
  refusedBy(ok(), GH({ 'api user': { stderr: 'gh: Bad credentials (HTTP 401)\n', code: 1 } }), /Bad credentials/)
  refusedBy(ok(), GH({ 'api --paginate --slurp repos/{owner}/{repo}/issues/12/comments': { stderr: 'gh: Server Error (HTTP 500)\n', code: 1 } }), /HTTP 500/)
})

const CLOSES_12_13 = GH(openPrs('Fixes the CSV export.\n\nCloses #12\nCloses #13\n'))
const for13 = (...reports) => [...ok(), ...reports]
const sameAsBefore = async (reports, gh) => {
  const { verdict, parseReport } = await import(SCRIPT)
  const r = run(reports, undefined, gh)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, verdict({ round: 1, head: HEAD, branch: '12-csv', reports: reports.map((t, k) => parseReport(t, `r${k}`)) }))
}

test('#270 AC1: the PR closes #12 and #13, reports cover #12 only: nothing to post, #13 named', () => {
  refusedBy(for13(), CLOSES_12_13, /INCONCLUSIVE: the PR closes #13, but there is no spec report for #13/)
})

test("#270 AC2: a spec report for #13 without its standards report names #13's missing standards report", () => {
  refusedBy(for13('B' + block(spec({ issue: 13, spec: SPEC_13 }))), CLOSES_12_13, /no standards report for #13/)
})

test('#270 AC3: reports for every closed Issue, or a PR body with no Closes line, give the same comment as before', async () => {
  await sameAsBefore(for13('B' + block(spec({ issue: 13, spec: SPEC_13 })), 'C' + block(standards({ issue: 13 }))), CLOSES_12_13)
  await sameAsBefore(ok(), GH(openPrs('No closing line here.')))
})

test('#270 AC4: no open PR gives the same comment as before; a failing PR lookup posts nothing', async () => {
  await sameAsBefore(ok(), GH(openPrs()))
  refusedBy(ok(), GH({ 'api repos/{owner}/{repo}/pulls?head={owner}:12-csv&state=open': { stderr: 'gh: Server Error (HTTP 502)\n', code: 1 } }), /HTTP 502/)
})

test('#270 AC5: the verify skill names a closed Issue with no report as a cause of INCONCLUSIVE', () => {
  const skill = readFileSync(join(ROOT, 'plugins/macro-loop/skills/verify/SKILL.md'), 'utf8')
  assert.match(skill, /INCONCLUSIVE when [^\n]*an Issue the PR \(`--pr`, else the branch's\) closes lacks a spec or standards report/)
})

test('#271: a trusted spec from which no criterion can be read posts nothing and names the spec comment', () => {
  const lines = (line) => ['<!-- macro-loop:spec -->', '## Spec', '', '**Acceptance criteria**', line('AC1'), line('AC2')].join('\n')
  const why = /INCONCLUSIVE: no acceptance-criterion line could be read from #12's spec comment 5976278327/
  for (const line of [(id) => `- ${id}. something · check: test`, (id) => `- [ ] **${id}** something · check: test`]) {
    const gh = GH(issueComments(12, [comment(SPEC_ID, 'carol', lines(line))]))
    for (const criteria of [[], spec().criteria]) refusedBy(ok(spec({ criteria })), gh, why)
  }
  // A spec in the template's format still gives a verdict.
  const r = run(ok())
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^## Verify: PASS/m)
})

const OFF_TEMPLATE = GH(issueComments(12, [comment(SPEC_ID, 'carol', [specBody('AC1'), '- [ ] AC2. empty input, judged by reading'].join('\n'))]))

test('#279 AC1: a spec report that leaves out a criterion whose line has no `check:` posts nothing and names it', () => {
  refusedBy(ok(spec({ criteria: [met('AC1', 'CSV quoted fields')] })), OFF_TEMPLATE, /does not judge AC2 of spec comment 5976278327/)
})

test('#279 AC2: a report that judges every criterion, those without `check:` included, gives the same comment as before', async () => {
  await sameAsBefore(ok(), OFF_TEMPLATE)
})

const prArgs = (round = '1') => ['--round', round, '--head', HEAD, '--branch', 'pr-3', '--pr', '3']
// PR 3 on the branch pr-3, which the branch lookup would not find, with the comments given.
const PR3 = (body, list = [], over = {}) => GH({ 'api repos/{owner}/{repo}/pulls/3': { stdout: { number: 3, body } }, ...issueComments(3, list), ...over })

test('#279 AC3: with --pr 3 on the branch pr-3, a PR closing #12 and #13 with reports for #12 only names #13', () => {
  const r = run(ok(), prArgs(), PR3('Closes #12\nCloses #13\n'))
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, /INCONCLUSIVE: the PR closes #13, but there is no spec report for #13/)
})

test('#279 AC4: without --pr, the Issues a PR closes are still found by the branch open PR', () => {
  refusedBy(ok(), GH(openPrs('Closes #12\nCloses #13\n')), /the PR closes #13, but there is no spec report for #13/)
})

test('#279 AC5: the verify skill passes the PR number to verdict.mjs with --pr when there is a PR', () => {
  const skill = readFileSync(join(ROOT, 'plugins/macro-loop/skills/verify/SKILL.md'), 'utf8')
  assert.match(skill, /scripts\/verdict\.mjs [^\n]*\[--pr <pr\.number>\]/)
})

const verdictComment = (login, sha, created_at) => ({ id: 901, user: { login }, body: `<!-- macro-loop:verify round=1${sha ? ` sha=${sha}` : ''} -->\n## Verify: NEEDS-FIX (round 1 of 3)`, created_at })
const specAt = (updated_at) => issueComments(12, [{ ...comment(SPEC_ID, 'carol', specBody('AC1', 'AC2')), updated_at }])
const T0 = '2026-11-20T10:00:00Z'
const T1 = '2026-11-21T10:00:00Z'
const EDIT_HEAD = 'Decide first: a spec was edited after the previous verdict:'
const EDITED = '- #12: the spec changed since round 1 on this head; a person confirms the edit.'
const CANNOT_TELL = '- #12: the spec was updated after round 1, whose verdict recorded no head, so it cannot tell whether the spec changed on this head; a person confirms the edit.'

test('#279 AC6: a spec updated after the previous verdict on the same head adds one line; marker and result unchanged', () => {
  const r = run(ok(), prArgs('2'), PR3('Closes #12\n', [verdictComment('carol', HEAD, T0)], specAt(T1)))
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.includes(`${EDIT_HEAD}\n\n${EDITED}\n`), r.stdout)
  assert.equal(r.stdout.split(EDITED).length, 2)
  const plain = run(ok(), prArgs('2'), PR3('Closes #12\n', [verdictComment('carol', HEAD, T1)], specAt(T0)))
  assert.equal(plain.status, 0, plain.stderr)
  assert.deepEqual(r.stdout.split('\n').slice(0, 2), plain.stdout.split('\n').slice(0, 2))
  assert.equal(r.stdout.replace(`${EDIT_HEAD}\n\n${EDITED}\n`, 'Nothing to decide first.\n'), plain.stdout)
})

test('#279 AC7: no line when the spec was not updated after the verdict, the verdict judged another head, or there is no PR', () => {
  for (const gh of [
    PR3('Closes #12\n', [verdictComment('carol', HEAD, T1)], specAt(T0)),
    PR3('Closes #12\n', [verdictComment('carol', 'abcdef1234567', T0)], specAt(T1)),
    PR3('Closes #12\n', [verdictComment('mallory', HEAD, T0)], specAt(T1)),
  ]) {
    const r = run(ok(), prArgs('2'), gh)
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /Nothing to decide first\./)
  }
  const none = run(ok(), undefined, GH(specAt(T1)))
  assert.equal(none.status, 0, none.stderr)
  assert.match(none.stdout, /Nothing to decide first\./)
})

test('#279 AC11: a previous verdict without a sha and a spec updated after it gives a cannot-tell line; the result does not change', () => {
  const r = run(ok(), prArgs('2'), PR3('Closes #12\n', [verdictComment('carol', null, T0)], specAt(T1)))
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.includes(`${EDIT_HEAD}\n\n${CANNOT_TELL}\n`), r.stdout)
  assert.match(r.stdout, /^## Verify: PASS \(1 of 2 criteria ran, round 2 of 3\)$/m)
})

test('#279: the previous verdict is the one trust.mjs reads as pr.lastVerdict, a later trusted one with a loose marker included (ADR-0009)', () => {
  const loose = { id: 902, user: { login: 'Carol' }, body: '<!-- macro-loop:verify round=2 sha=OLD -->\n## Verify: NEEDS-FIX (round 2 of 3)', created_at: '2026-11-22T10:00:00Z' }
  const r = run(ok(), prArgs('3'), PR3('Closes #12\n', [verdictComment('carol', HEAD, T0), loose], specAt(T1)))
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Nothing to decide first\./)
})

test('#279 AC8: a failing gh call reading the PR by number or its verdict comments posts nothing and names the error', () => {
  for (const [over, why] of [
    [{ 'api repos/{owner}/{repo}/pulls/3': { stderr: 'gh: Not Found (HTTP 404)\n', code: 1 } }, /pulls\/3 failed: gh: Not Found \(HTTP 404\)/],
    [{ 'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stderr: 'gh: Server Error (HTTP 500)\n', code: 1 } }, /issues\/3\/comments failed: gh: Server Error \(HTTP 500\)/],
  ]) {
    const r = run(ok(), prArgs(), PR3('Closes #12\n', [], over))
    assert.notEqual(r.status, 0)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, why)
  }
})

test('#279 AC9: the verifier hooks description states as many rules as it lists', () => {
  const { description } = JSON.parse(readFileSync(join(ROOT, 'plugins/macro-loop/hooks/hooks.json'), 'utf8'))
  const m = /to (\w+) rules: (.*?)\. Every other call/.exec(description)
  assert.ok(m, description)
  assert.equal(['one', 'two', 'three', 'four', 'five', 'six', 'seven'].indexOf(m[1]) + 1, m[2].split(/; (?:and )?/).length)
})

// #395: the Design axis. A spec with `UI: yes` needs a design report; only its objective
// findings (contrast, focus, layout, token) change the verdict.
const DESIGN_PROSE = '| Screen | What it shows |\n|---|---|\n| 1920x1080 | the jobs table |'
const design = (over = {}) => ({ axis: 'design', issue: 12, head: HEAD, screenshots: ['1920x1080', '390x844'], findings: [], notes: [], couldNotRun: [], ...over })
const uiSpecBody = (...ids) => specBody(...ids).replace('## Spec', '## Spec\n\nUI: yes\nPlacement: option a (https://example.com/page)')
const UI_GH = GH(issueComments(12, [comment(SPEC_ID, 'carol', uiSpecBody('AC1', 'AC2'))]))
const withDesign = (d = design()) => [...ok(), DESIGN_PROSE + block(d)]
const designFinding = (text, kind, over = {}) => ({ finding: text, kind, class: CLASS, alsoAt: [], ...over })

test('#395 AC10: each objective Design finding (contrast, focus, layout, token) makes the verdict NEEDS-FIX', () => {
  for (const kind of ['contrast', 'focus', 'layout', 'token']) {
    const r = run(withDesign(design({ findings: [designFinding(`the jobs table fails on ${kind}`, kind)] })), undefined, UI_GH)
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /^## Verify: NEEDS-FIX \(round 1 of 3\)$/m, kind)
    assert.match(r.stdout, new RegExp(`^- V1 Design \\(${kind}\\): the jobs table fails on ${kind}\\. Class: `, 'm'))
    assert.match(r.stdout, /to fix the Spec and Design findings/)
  }
})

test('#395 AC10: a Design finding of another kind posts nothing', () => {
  const r = run(withDesign(design({ findings: [designFinding('it looks dull', 'look')] })), undefined, UI_GH)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /finding that is not \{finding, kind/)
})

test('#395 AC11: a Design report with only notes leaves the verdict to Spec and Standards, and the notes are in the comment', () => {
  const notes = ['similar to the mockup in both orderings: the header and the table match', 'the badges look heavier than in the mockup']
  const pass = run(withDesign(design({ notes })), undefined, UI_GH)
  assert.equal(pass.status, 0, pass.stderr)
  assert.match(pass.stdout, /^## Verify: PASS \(/m)
  assert.ok(pass.stdout.includes(`### Design\n\n${DESIGN_PROSE}\n\nDesign notes (they never change the verdict):\n\n- ${notes[0]}\n- ${notes[1]}\n`))
  const fail = run([...ok(spec({ criteria: [met('AC1', 'CSV quoted fields'), unmet('AC2', 'empty input')] })), DESIGN_PROSE + block(design({ notes }))], undefined, UI_GH)
  assert.match(fail.stdout, /^## Verify: NEEDS-FIX/m)
  assert.match(fail.stdout, /to fix the Spec findings;/)
  assert.ok(fail.stdout.includes(`- ${notes[0]}`))
})

test('#395 AC12: a spec without `UI: yes` needs no design report (guards existing behavior)', () => {
  const r = run(ok())
  assert.equal(r.status, 0, r.stderr)
  assert.doesNotMatch(r.stdout, /### Design/)
})

test('#395 AC12: a spec with `UI: yes` and no design report is INCONCLUSIVE and posts nothing', () => {
  const r = run(ok(), undefined, UI_GH)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /INCONCLUSIVE: #12's spec has `UI: yes`, but there is no design report for #12/)
})

test('#395 D11: a Design verifier that could not run makes the run INCONCLUSIVE', () => {
  const r = run(withDesign(design({ screenshots: [], couldNotRun: ['npm run dev: the app did not start'] })), undefined, UI_GH)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /INCONCLUSIVE: the design verifier for #12 could not run: npm run dev: the app did not start/)
})

test('#395 D9: a Design report that ran without both screen sizes posts nothing', () => {
  const r = run(withDesign(design({ screenshots: ['1920x1080'] })), undefined, UI_GH)
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /screenshots` at 1920x1080 and 390x844/)
})

test('#395 D11: a design report for an Issue whose spec has no `UI: yes` posts nothing', () => {
  const r = run(withDesign())
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /a design report for #12, whose trusted spec has no `UI: yes` line/)
})

const crashRule = () => {
  const text = readFileSync(join(ROOT, 'plugins/macro-loop/agents/verifier.md'), 'utf8')
  const from = text.indexOf('When a check you are allowed to run crashes or cannot run')
  assert.ok(from > 0, 'the verifier has no rule for a check that crashes')
  const [head, broke, rest] = text.slice(from, text.indexOf('\nReport:', from)).split('\n- ')
  return { head, broke, rest }
}

test('#402 AC1: a check that crashes on the head is run on the base too, and is unmet when it runs there', () => {
  const { head, broke } = crashRule()
  assert.match(head, /run the same command on `<Base>`/)
  assert.match(broke, /runs on the base without that crash/)
  assert.match(broke, /criterion is unmet/)
  assert.match(broke, /never under \*\*Could not run\*\*/)
})

test('#402 AC2: every other check that cannot run stays under Could not run', () => {
  const { rest } = crashRule()
  for (const cause of ['a missing tool', 'a denied permission', 'a crash on both sides', 'a base you could not try']) assert.ok(rest.includes(cause), cause)
  assert.match(rest, /under \*\*Could not run\*\* with the error/)
  assert.match(rest, /INCONCLUSIVE/)
})
