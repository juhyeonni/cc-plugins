import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { outcome, prompt, runFlags, skipReason } from '../../scripts/ci-verify.mjs'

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

test('#346 AC7: both run flags are yes for a trusted PR author and no otherwise', () => {
  assert.equal(runFlags(true), 'yes')
  assert.equal(runFlags(false), 'no')
  assert.deepEqual(prompt(7, true).split('\n').slice(1), ['CI: yes', 'Run spec commands: yes', 'Run tests and lint: yes'])
  assert.deepEqual(prompt(7, false).split('\n').slice(1), ['CI: yes', 'Run spec commands: no', 'Run tests and lint: no'])
})

test('#346 AC8: PASS for the head exits 0; NEEDS-FIX, or no verdict for the head, exits non-zero', () => {
  const pr = (over) => ({ head: 'abc1234def', round: 2, lastVerdictSha: 'abc1234def', lastVerdictResult: 'PASS', ...over })
  assert.equal(outcome(pr()).code, 0)
  assert.equal(outcome(pr({ lastVerdictResult: 'NEEDS-FIX' })).code, 1)
  assert.equal(outcome(pr({ lastVerdictSha: '9999999' })).code, 1)
  assert.equal(outcome(pr({ lastVerdictSha: null, lastVerdictResult: null, round: 1 })).code, 1)
  assert.match(outcome(pr({ lastVerdictSha: null })).message, /^INCONCLUSIVE/)
})

test('#346 AC9: without ANTHROPIC_API_KEY the job says it skipped, calls nothing and exits 0', () => {
  assert.match(skipReason({}), /fork/)
  assert.equal(skipReason({ ANTHROPIC_API_KEY: 'k' }), null)
  // PATH is empty: a call to gh, git or Claude would fail the run.
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-verify.mjs')], { env: { PATH: '' }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Skipped: no ANTHROPIC_API_KEY/)
})
