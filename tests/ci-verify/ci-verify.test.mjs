import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergedSkip, outcome, prompt, runFlags, skipReason, stopReason } from '../../scripts/ci-verify.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/verify.yml'), 'utf8')

test('#346 AC1: the workflow starts on ready_for_review and on the verify label, and on nothing else', () => {
  assert.match(WORKFLOW, /^ {2}pull_request:\n {4}types: \[ready_for_review, labeled\]$/m)
  assert.match(WORKFLOW, /^ {4}if: github\.event\.action == 'ready_for_review' \|\| github\.event\.label\.name == 'verify'$/m)
  assert.doesNotMatch(WORKFLOW, /\bpush:|synchronize|opened/)
})

test('#346 AC2: the workflow uses pull_request, never pull_request_target', () => {
  assert.match(WORKFLOW, /^ {2}pull_request:$/m)
  assert.doesNotMatch(WORKFLOW, /^\s*pull_request_target:/m)
})

test('#346 AC14: the workflow checks out the base commit, so ci-verify.mjs and the plugin are the base\'s', () => {
  const checkout = WORKFLOW.indexOf('actions/checkout@')
  const run = WORKFLOW.indexOf('node scripts/ci-verify.mjs')
  assert.ok(checkout >= 0 && run > checkout)
  assert.match(WORKFLOW.slice(checkout, run), /^ {10}ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}$/m)
  assert.equal(WORKFLOW.match(/actions\/checkout@/g).length, 1)
})

test('#346 AC7: both run flags are yes for a trusted PR author and no otherwise', () => {
  assert.equal(runFlags(true), 'yes')
  assert.equal(runFlags(false), 'no')
  assert.deepEqual(prompt(7, true).split('\n').slice(1), ['CI: yes', 'Run spec commands: yes', 'Run tests and lint: yes'])
  assert.deepEqual(prompt(7, false).split('\n').slice(1), ['CI: yes', 'Run spec commands: no', 'Run tests and lint: no'])
})

test('#346 AC8: a PASS this run posted exits 0; NEEDS-FIX, or no new verdict for the head, exits non-zero', () => {
  const before = { head: 'abc1234def', round: 1, lastVerdictSha: null, lastVerdictResult: null }
  const after = (over) => ({ head: 'abc1234def', round: 2, lastVerdictSha: 'abc1234def', lastVerdictResult: 'PASS', ...over })
  assert.equal(outcome(before, after()).code, 0)
  assert.equal(outcome(before, after({ lastVerdictResult: 'NEEDS-FIX' })).code, 1)
  assert.equal(outcome(before, after({ lastVerdictSha: '9999999' })).code, 1)
  assert.equal(outcome(before, before).code, 1)
  assert.match(outcome(before, before).message, /^INCONCLUSIVE/)
  // A session's PASS for this head was there before the run, and the run posted nothing.
  assert.equal(outcome(after(), after()).code, 1)
  assert.match(outcome(after(), after()).message, /^INCONCLUSIVE/)
})

test('#346 AC9: without ANTHROPIC_API_KEY the job says it skipped, calls nothing and exits 0', () => {
  assert.match(skipReason({}), /fork/)
  assert.equal(skipReason({ ANTHROPIC_API_KEY: 'k' }), null)
  // PATH is empty: a call to gh, git or Claude would fail the run.
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-verify.mjs')], { env: { PATH: '' }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Skipped: no ANTHROPIC_API_KEY/)
})

test('a PR merged before the run starts is skipped, and one merged during a run that posted no verdict exits 0', () => {
  assert.match(mergedSkip(7), /^Skipped: PR #7 is already merged/)
  const before = { head: 'abc1234def', round: 1, lastVerdictSha: null, lastVerdictResult: null }
  assert.equal(outcome(before, before, true).code, 0)
  assert.match(outcome(before, before, true).message, /^Skipped: the PR was merged during this run/)
  // A verdict this run posted still decides the check, merged or not.
  const needsFix = { head: 'abc1234def', round: 2, lastVerdictSha: 'abc1234def', lastVerdictResult: 'NEEDS-FIX' }
  assert.equal(outcome(before, needsFix, true).code, 1)
})

test('a PR with no Closes line, or past the round cap with a NEEDS-FIX, is skipped before the agent starts', () => {
  const pr = (over) => ({ closesAll: [12], round: 1, lastVerdictResult: null, ...over })
  assert.equal(stopReason(7, pr()), null)
  assert.match(stopReason(7, pr({ closesAll: [] })), /^Skipped: PR #7 has no Closes/)
  // Three verdicts, the newest NEEDS-FIX: verify's cap.
  assert.match(stopReason(7, pr({ round: 4, lastVerdictResult: 'NEEDS-FIX' })), /^Skipped: PR #7 is past verify's round cap/)
  // Round 3 still runs, and a PASS past round 3 is not the cap.
  assert.equal(stopReason(7, pr({ round: 3, lastVerdictResult: 'NEEDS-FIX' })), null)
  assert.equal(stopReason(7, pr({ round: 4, lastVerdictResult: 'PASS' })), null)
})
