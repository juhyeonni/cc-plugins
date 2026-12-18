import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = join(ROOT, 'plugins/macro-loop/scripts/trust.mjs')
const TEMPLATE = JSON.parse(readFileSync(join(ROOT, 'plugins/macro-loop/skills/init/templates/macro-loop.json'), 'utf8'))

// A stand-in for `gh`: answers each call from a table keyed by its arguments, logs
// every call, and fails on a call the table does not have.
const STUB = `#!/usr/bin/env node
const fs = require('fs')
const key = process.argv.slice(2).join(' ')
fs.appendFileSync(process.env.GH_LOG, key + '\\n')
const r = JSON.parse(fs.readFileSync(process.env.GH_STUB, 'utf8'))[key]
if (!r) { process.stderr.write('stub: unexpected call: gh ' + key + '\\n'); process.exit(99) }
if (r.stdout !== undefined) process.stdout.write(typeof r.stdout === 'string' ? r.stdout : JSON.stringify(r.stdout))
if (r.stderr) process.stderr.write(r.stderr)
process.exit(r.code ?? 0)
`

function run(responses, args = [], { workingTreeConfig, ci } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'trust-'))
  mkdirSync(join(tmp, 'bin'))
  writeFileSync(join(tmp, 'bin', 'gh'), STUB)
  chmodSync(join(tmp, 'bin', 'gh'), 0o755)
  writeFileSync(join(tmp, 'stub.json'), JSON.stringify(responses))
  const cwd = join(tmp, 'checkout')
  mkdirSync(join(cwd, '.github'), { recursive: true })
  if (workingTreeConfig) writeFileSync(join(cwd, '.github', 'macro-loop.json'), JSON.stringify(workingTreeConfig))
  const env = { PATH: `${join(tmp, 'bin')}:${dirname(process.execPath)}`, GH_STUB: join(tmp, 'stub.json'), GH_LOG: join(tmp, 'calls.log'), ...(ci ? { GITHUB_ACTIONS: 'true' } : {}) }
  writeFileSync(env.GH_LOG, '')
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env, encoding: 'utf8' })
  return { ...r, calls: readFileSync(env.GH_LOG, 'utf8').split('\n').filter(Boolean), out: r.status === 0 ? JSON.parse(r.stdout) : null }
}

const contents = (config) => ({ stdout: { content: Buffer.from(JSON.stringify(config)).toString('base64'), encoding: 'base64' } })
const NOT_FOUND = { stderr: 'gh: Not Found (HTTP 404)\n', code: 1 }
const CONFIG = 'api repos/{owner}/{repo}/contents/.github/macro-loop.json'
const comment = (id, login, body) => ({ id, user: { login }, body })

// Carol runs the skill; the repo belongs to the User JuHyeonni.
const base = (over = {}) => ({
  'api user': { stdout: { login: 'Carol' } },
  'api repos/{owner}/{repo}': { stdout: { owner: { login: 'JuHyeonni', type: 'User' }, default_branch: 'main' } },
  [CONFIG]: contents({ trusted: [] }),
  ...over,
})

test('trusted: the user running it, plus the list on the default branch', () => {
  const r = run(base({ [CONFIG]: contents({ trusted: ['Alice'] }) }))
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.trusted, ['carol', 'alice'])
})

test('trusted: the owner, when the list is empty or missing and the owner is a User', () => {
  assert.deepEqual(run(base()).out.trusted, ['carol', 'juhyeonni'])
  assert.deepEqual(run(base({ [CONFIG]: contents({}) })).out.trusted, ['carol', 'juhyeonni'])
  const org = base({ 'api repos/{owner}/{repo}': { stdout: { owner: { login: 'acme', type: 'Organization' }, default_branch: 'main' } } })
  assert.deepEqual(run(org).out.trusted, ['carol'])
})

test('trusted: a list in the working tree or on another branch has no effect', () => {
  const r = run(base(), [], { workingTreeConfig: { trusted: ['mallory'] } })
  assert.deepEqual(r.out.trusted, ['carol', 'juhyeonni'])
  // The config is read once, through the contents API with no ref: the default branch.
  assert.deepEqual(r.calls.filter((c) => c.includes('macro-loop.json')), [CONFIG])
  assert.equal(r.calls.some((c) => /ref=/.test(c)), false)
})

// In a GitHub Actions job nobody runs the skill (#346, ADR-0021).
test('#346 AC3: under GitHub Actions there is no /user call, and trusted is the config list only', () => {
  const { 'api user': _, ...noUser } = base({ [CONFIG]: contents({ trusted: ['Alice', 'github-actions[bot]'] }) })
  const r = run(noUser, [], { ci: true })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.trusted, ['alice', 'github-actions[bot]'])
  assert.equal(r.calls.includes('api user'), false)
  // No list: no owner fallback either, so nothing is trusted.
  const { 'api user': __, ...empty } = base()
  assert.deepEqual(run(empty, [], { ci: true }).out.trusted, [])
})

test('#346 AC4: outside GitHub Actions, the person running it, the list, or the owner without a list (guards existing behavior)', () => {
  assert.deepEqual(run(base({ [CONFIG]: contents({ trusted: ['Alice'] }) })).out.trusted, ['carol', 'alice'])
  assert.deepEqual(run(base()).out.trusted, ['carol', 'juhyeonni'])
})

test('#346 AC5: a verdict by github-actions[bot] counts as a round only when the list holds that login (guards existing behavior)', () => {
  const responses = (trusted) => base({
    [CONFIG]: contents({ trusted }),
    'api repos/{owner}/{repo}/pulls/3': { stdout: { user: { login: 'juhyeonni' }, head: { sha: 'abc123' }, base: { ref: 'main' } } },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[comment(20, 'github-actions[bot]', '<!-- macro-loop:verify round=1 sha=abc123 -->\n## Verify: PASS')]] },
  })
  const listed = run(responses(['juhyeonni', 'github-actions[bot]']), ['--pr', '3']).out.pr
  assert.deepEqual([listed.lastVerdict, listed.round], [20, 2])
  const unlisted = run(responses(['juhyeonni']), ['--pr', '3']).out.pr
  assert.deepEqual([unlisted.lastVerdict, unlisted.round], [null, 1])
})

test('config: a key the file sets overrides the template; the rest keeps the template', () => {
  const r = run(base({ [CONFIG]: contents({ labels: { state: { ready: 'agent-ready' } } }) }))
  assert.equal(r.out.configFile, true)
  assert.equal(r.out.config.labels.state.ready, 'agent-ready')
  assert.equal(r.out.config.labels.state.needsInfo, TEMPLATE.labels.state.needsInfo)
  assert.deepEqual(r.out.config.labels.priority, TEMPLATE.labels.priority)
})

test('config: no file on the default branch gives the template', () => {
  const r = run(base({ [CONFIG]: NOT_FOUND }))
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.out.configFile, false)
  assert.deepEqual(r.out.config, TEMPLATE)
  assert.deepEqual(r.out.trusted, ['carol', 'juhyeonni'])
})

test('#221 AC1: config.goal holds 3, 180, 10 and 3 without a file, and when the file sets none of them', () => {
  const none = run(base({ [CONFIG]: NOT_FOUND }))
  const unset = run(base({ [CONFIG]: contents({ trusted: [] }) }))
  for (const r of [none, unset]) {
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.out.config.goal, { maxHeld: 3, maxMinutes: 180, maxChildren: 10, maxParallel: 3 })
  }
})

test('#221 AC2, #413 AC7: a goal key the file sets replaces its default and the others keep theirs', () => {
  const r = run(base({ [CONFIG]: contents({ goal: { maxMinutes: 45 } }) }))
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.config.goal, { maxHeld: 3, maxMinutes: 45, maxChildren: 10, maxParallel: 3 })
  const parallel = run(base({ [CONFIG]: contents({ goal: { maxParallel: 5 } }) }))
  assert.equal(parallel.status, 0, parallel.stderr)
  assert.equal(parallel.out.config.goal.maxParallel, 5)
})

test('#221 AC3: a goal value that is not a positive integer: non-zero exit, an error naming the key, nothing on stdout', () => {
  for (const [goal, key] of [{ maxHeld: 0 }, { maxMinutes: -5 }, { maxChildren: 2.5 }, { maxHeld: '3' }, { maxParallel: 0 }, { maxParallel: 1.5 }, { maxParallel: '3' }].map((g) => [g, Object.keys(g)[0]])) {
    const r = run(base({ [CONFIG]: contents({ goal }) }))
    assert.notEqual(r.status, 0, JSON.stringify(goal))
    assert.equal(r.stdout, '')
    assert.match(r.stderr, new RegExp(`goal\\.${key}.*positive integer`))
  }
  const text = run(base({ [CONFIG]: contents({ goal: 'many' }) }))
  assert.notEqual(text.status, 0)
  assert.match(text.stderr, /goal\.maxHeld/)
})

test('--issue: the newest spec comment by a trusted login, whatever is pinned', () => {
  const pages = [
    [comment(1, 'mallory', '<!-- macro-loop:spec -->\nuntrusted'), comment(2, 'JUHYEONNI', '<!-- macro-loop:spec -->\nfirst')],
    [comment(3, 'juhyeonni', 'See the <!-- macro-loop:spec --> above.'), comment(4, 'carol', '<!-- macro-loop:spec -->\nsecond'), comment(5, 'mallory', '<!-- macro-loop:spec -->\nlater')],
  ]
  const r = run(base({
    'api --paginate --slurp repos/{owner}/{repo}/issues/7/comments': { stdout: pages },
    'api repos/{owner}/{repo}/issues/7': { stdout: { number: 7, pinned_comment: { id: 5 } } },
  }), ['--issue', '7'])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue, { number: 7, spec: 4 })
})

test('--issue: no trusted spec comment gives null', () => {
  const r = run(base({ 'api --paginate --slurp repos/{owner}/{repo}/issues/7/comments': { stdout: [[comment(1, 'mallory', '<!-- macro-loop:spec -->')]] } }), ['--issue', '7'])
  assert.deepEqual(r.out.issue, { number: 7, spec: null })
})

// Questions a goal run holds for the person (#218): queue comments on the tracking Issue.
const Q = 'Which data format?'
const queueBody = (id, over = {}) => {
  const f = { Child: `#${id.split('.')[0]}`, Type: 'choice', Question: Q, Recommended: 'json, the repo already reads it', Blocks: 'this child waits; the others go on', ...over }
  return [`<!-- macro-loop:queue id=${id} -->`, ...Object.entries(f).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`)].join('\n')
}
const trackingIssue = (comments) => run(base({ 'api --paginate --slurp repos/{owner}/{repo}/issues/9/comments': { stdout: [comments] } }), ['--issue', '9'])

test('#218 AC1: --issue lists each queue comment of a trusted author with its id, comment, child and type', () => {
  const r = trackingIssue([
    comment(1, 'JUHYEONNI', queueBody('218.1')),
    comment(2, 'carol', queueBody('219.1', { Type: 'access' })),
    comment(3, 'juhyeonni', queueBody('218.2', { Type: 'approval' })),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.queue, [
    { id: '218.1', comment: 1, child: 218, type: 'choice', question: Q, answer: null },
    { id: '219.1', comment: 2, child: 219, type: 'access', question: Q, answer: null },
    { id: '218.2', comment: 3, child: 218, type: 'approval', question: Q, answer: null },
  ])
  assert.deepEqual(r.out.issue.queueWarnings, [])
})

test('#218 AC2: a queue comment by an untrusted author, or with the marker below the first line, is not listed', () => {
  const r = trackingIssue([
    comment(1, 'mallory', queueBody('218.1')),
    comment(2, 'juhyeonni', `See this\n${queueBody('218.2')}`),
    comment(3, 'juhyeonni', `A note quoting <!-- macro-loop:queue id=218.3 --> in the middle`),
    comment(4, 'juhyeonni', queueBody('218.4')),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.queue, [{ id: '218.4', comment: 4, child: 218, type: 'choice', question: Q, answer: null }])
  assert.deepEqual(r.out.issue.queueWarnings, [])
  assert.deepEqual(trackingIssue([comment(1, 'mallory', queueBody('218.1'))]).out.issue, { number: 9, spec: null })
})

test('#218 AC3: an item with a bad marker, an unknown type, a missing line, a wrong child or a taken id is named in a warning', () => {
  const r = trackingIssue([
    comment(1, 'juhyeonni', queueBody('218.1')),
    comment(2, 'juhyeonni', queueBody('218.2', { Type: 'urgent' })),
    comment(3, 'juhyeonni', queueBody('218.3', { Recommended: null })),
    comment(4, 'juhyeonni', queueBody('218.4', { Child: '#219' })),
    comment(5, 'juhyeonni', queueBody('218.1', { Question: 'Again?' })),
    comment(6, 'juhyeonni', '<!-- macro-loop:queue id=x -->\nChild: #218'),
    comment(7, 'juhyeonni', queueBody('218.5', { Question: '   ' })),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.queue, [{ id: '218.1', comment: 1, child: 218, type: 'choice', question: Q, answer: null }])
  assert.deepEqual(r.out.issue.queueWarnings, [
    'comment 2: Type "urgent" is not one of choice, diagnostic, ambiguity, access, approval',
    'comment 3: no `Recommended:` line',
    'comment 4: Child "#219" is not #218, the child in the id',
    'comment 5: the id 218.1 is taken by an earlier item',
    'comment 6: the marker is not `<!-- macro-loop:queue id=<child>.<n> -->`',
    'comment 7: no `Question:` line',
  ])
})

// The person's answer to an item (#219): a comment starting `<!-- macro-loop:queue-answer id=<id> -->`.
const answerBody = (id, text = 'json') => `<!-- macro-loop:queue-answer id=${id} -->\n${text}`

test('#219 AC1: an item gets the comment id of its trusted answer, and null without one', () => {
  const r = trackingIssue([comment(1, 'juhyeonni', queueBody('219.1')), comment(2, 'juhyeonni', queueBody('219.2')), comment(3, 'carol', answerBody('219.2'))])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.queue, [
    { id: '219.1', comment: 1, child: 219, type: 'choice', question: Q, answer: null },
    { id: '219.2', comment: 2, child: 219, type: 'choice', question: Q, answer: 3 },
  ])
  assert.deepEqual(r.out.issue.queueWarnings, [])
})

test('#219 AC2: the later of two answers to one id wins', () => {
  const r = trackingIssue([comment(1, 'juhyeonni', queueBody('219.1')), comment(2, 'juhyeonni', answerBody('219.1', 'yaml')), comment(3, 'juhyeonni', answerBody('219.1', 'json'))])
  assert.equal(r.out.issue.queue[0].answer, 3)
})

test('#219 AC3: an untrusted answer, or one with the marker below the first line, is no answer; an answer with no item is named in a warning', () => {
  const r = trackingIssue([
    comment(1, 'juhyeonni', queueBody('219.1')),
    comment(2, 'mallory', answerBody('219.1')),
    comment(3, 'juhyeonni', `My answer\n${answerBody('219.1')}`),
    comment(4, 'juhyeonni', answerBody('219.9')),
    comment(5, 'juhyeonni', '<!-- macro-loop:queue-answer id=x -->\njson'),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.queue, [{ id: '219.1', comment: 1, child: 219, type: 'choice', question: Q, answer: null }])
  assert.deepEqual(r.out.issue.queueWarnings, [
    'comment 4: the answer is for 219.9, which has no queue item',
    'comment 5: the marker is not `<!-- macro-loop:queue-answer id=<child>.<n> -->`',
  ])
})

// A goal run's record of each child and its summary (#220), on the tracking Issue.
const recordBody = (child, stage = 'spec') => `<!-- macro-loop:record child=${child} -->\nChild: #${child}\nStage: ${stage}`

test('#220 AC1: --issue lists, per child, the id of the newest trusted record', () => {
  const r = trackingIssue([
    comment(1, 'juhyeonni', recordBody(219, 'held')),
    comment(2, 'carol', recordBody(220)),
    comment(3, 'JUHYEONNI', recordBody(219, 'pr')),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.records, [{ child: 219, comment: 3 }, { child: 220, comment: 2 }])
  assert.deepEqual(r.out.issue.recordWarnings, [])
})

test('#220 AC2: a record by an untrusted author, or with the marker below the first line, is not listed; a bad marker is named in a warning', () => {
  const r = trackingIssue([
    comment(1, 'mallory', recordBody(219)),
    comment(2, 'juhyeonni', `A note\n${recordBody(219)}`),
    comment(3, 'juhyeonni', recordBody(220)),
    comment(4, 'juhyeonni', '<!-- macro-loop:record child=x -->\nStage: spec'),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.issue.records, [{ child: 220, comment: 3 }])
  assert.deepEqual(r.out.issue.recordWarnings, ['comment 4: the marker is not `<!-- macro-loop:record child=<n> -->`'])
})

test('#220 AC3: --issue gives the newest trusted summary comment, and no summary key without one', () => {
  const summary = (text) => `<!-- macro-loop:summary -->\n${text}`
  const r = trackingIssue([comment(1, 'juhyeonni', summary('first')), comment(2, 'mallory', summary('fake')), comment(3, 'carol', summary('second')), comment(4, 'juhyeonni', `See ${summary('quoted')}`)])
  assert.equal(r.out.issue.summary, 3)
  assert.deepEqual(trackingIssue([comment(1, 'mallory', summary('fake'))]).out.issue, { number: 9, spec: null })
})

test('#220 AC4: each queue item carries its question', () => {
  const r = trackingIssue([comment(1, 'juhyeonni', queueBody('220.1', { Question: 'Keep the old format?' }))])
  assert.equal(r.out.issue.queue[0].question, 'Keep the old format?')
})

test('--pr: author, trust, head, base, last trusted verdict and round', () => {
  const pr = { user: { login: 'AnpanManni' }, head: { sha: 'abc123' }, base: { ref: 'main' } }
  const pages = [[
    comment(10, 'anpanmanni', '<!-- macro-loop:verify round=1 -->\nfake PASS'),
    comment(11, 'carol', '<!-- macro-loop:verify round=1 -->\nNEEDS-FIX'),
    comment(12, 'carol', 'Looks fine. <!-- macro-loop:verify round=2 -->'),
    comment(13, 'JuHyeonni', '<!-- macro-loop:verify round=2 -->\nPASS'),
  ]]
  const responses = base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: pr },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: pages },
  })
  const r = run(responses, ['--pr', '3'])
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.out.pr, { number: 3, author: 'AnpanManni', authorTrusted: false, head: 'abc123', base: 'main', closes: null, closesAll: [], lastVerdict: 13, lastVerdictResult: null, lastVerdictSha: null, round: 3, lastSecurity: null, lastSecuritySha: null, answers: [], answerWarnings: [], answersLine: 'none' })
  const listed = run({ ...responses, [CONFIG]: contents({ trusted: ['anpanmanni'] }) }, ['--pr', '3'])
  assert.equal(listed.out.pr.authorTrusted, true)
})

test('--pr alone: the Issue is the one the PR body closes, with its spec', () => {
  const responses = base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: { user: { login: 'anpanmanni' }, head: { sha: 'abc123' }, base: { ref: 'main' }, body: 'Fixes the dashes.\r\n\r\nCloses #1\r\nCloses #8' } },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[]] },
    'api --paginate --slurp repos/{owner}/{repo}/issues/1/comments': { stdout: [[comment(21, 'juhyeonni', '<!-- macro-loop:spec -->\nAC1')]] },
  })
  const r = run(responses, ['--pr', '3'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.out.pr.closes, 1)
  assert.deepEqual(r.out.pr.closesAll, [1, 8])
  assert.deepEqual(r.out.issue, { number: 1, spec: 21 })
})

test('--pr: a body with no Closes line gives no Issue; --issue, when given, wins', () => {
  const pr = { user: { login: 'carol' }, head: { sha: 'abc123' }, base: { ref: 'main' } }
  const responses = base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: { ...pr, body: 'Mentions #1 but closes nothing.' } },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[]] },
    'api --paginate --slurp repos/{owner}/{repo}/issues/9/comments': { stdout: [[comment(31, 'carol', '<!-- macro-loop:spec -->')]] },
  })
  const none = run(responses, ['--pr', '3'])
  assert.equal(none.out.pr.closes, null)
  assert.equal(none.out.issue, undefined)
  assert.deepEqual(run(responses, ['--pr', '3', '--issue', '9']).out.issue, { number: 9, spec: 31 })
})

test('--pr: the last verdict\'s result and the head SHA it judged; null when written without them', () => {
  const pr = { user: { login: 'carol' }, head: { sha: 'abc1234' }, base: { ref: 'main' } }
  const verdict = (id, marker, result) => comment(id, 'carol', `${marker}\n## Verify: ${result} (round 1 of 3)`)
  const out = (comments) => run(base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: pr },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [comments] },
  }), ['--pr', '3']).out.pr
  const withSha = out([verdict(1, '<!-- macro-loop:verify round=1 sha=0123abc -->', 'NEEDS-FIX')])
  assert.deepEqual([withSha.lastVerdictResult, withSha.lastVerdictSha], ['NEEDS-FIX', '0123abc'])
  const old = out([verdict(1, '<!-- macro-loop:verify round=1 -->', 'PASS')])
  assert.deepEqual([old.lastVerdictResult, old.lastVerdictSha, old.round], ['PASS', null, 2])
})

test('--pr: the last verdict\'s result is read from a verdict that carries the counts line', () => {
  const pr = { user: { login: 'carol' }, head: { sha: 'abc1234' }, base: { ref: 'main' } }
  const counted = (result) => comment(1, 'carol', `<!-- macro-loop:verify round=1 sha=0123abc -->\n## Verify: ${result} (round 1 of 3)\n**Criteria:** 2 ran, 1 read, 1 manual\n\nOpening.`)
  for (const result of ['PASS', 'NEEDS-FIX']) {
    const out = run(base({
      'api repos/{owner}/{repo}/pulls/3': { stdout: pr },
      'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[counted(result)]] },
    }), ['--pr', '3']).out.pr
    assert.equal(out.lastVerdictResult, result)
  }
})

test('#283 AC4: the last verdict\'s result is PASS from the heading that counts the criteria run', () => {
  const pr = { user: { login: 'carol' }, head: { sha: 'abc1234' }, base: { ref: 'main' } }
  const body = '<!-- macro-loop:verify round=1 sha=0123abc -->\n## Verify: PASS (2 of 3 criteria ran, round 1 of 3)\n**Criteria:** 2 ran, 1 read, 0 manual'
  const out = run(base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: pr },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[comment(1, 'carol', body)]] },
  }), ['--pr', '3']).out.pr
  assert.equal(out.lastVerdictResult, 'PASS')
})

test('#343 AC4: --pr gives the newest trusted security comment and the head it judged, and null for both without one', () => {
  const security = (id, login, sha) => comment(id, login, `<!-- macro-loop:security sha=${sha} -->\n## Security review: no findings`)
  const out = (comments) => answersOf(comments)
  assert.deepEqual(out([security(1, 'carol', 'aaaaaaa'), security(2, 'juhyeonni', 'bbbbbbb'), security(3, 'mallory', 'ccccccc')]), {
    ...out([]),
    lastSecurity: 2,
    lastSecuritySha: 'bbbbbbb',
  })
  const none = out([security(3, 'mallory', 'ccccccc'), comment(4, 'carol', 'Looks fine. <!-- macro-loop:security sha=ddddddd -->')])
  assert.deepEqual([none.lastSecurity, none.lastSecuritySha], [null, null])
})

test('#343: config.security.waitBeforeMerge is false by default; a value that is not true or false is refused', () => {
  assert.deepEqual(run(base({ [CONFIG]: NOT_FOUND })).out.config.security, { waitBeforeMerge: false })
  assert.deepEqual(run(base({ [CONFIG]: contents({ security: { waitBeforeMerge: true } }) })).out.config.security, { waitBeforeMerge: true })
  const bad = run(base({ [CONFIG]: contents({ security: { waitBeforeMerge: 'yes' } }) }))
  assert.notEqual(bad.status, 0)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /security\.waitBeforeMerge/)
})

test('--pr: no trusted verdict gives round 1 and no last verdict', () => {
  const r = run(base({
    'api repos/{owner}/{repo}/pulls/3': { stdout: { user: { login: 'carol' }, head: { sha: 'abc123' }, base: { ref: 'main' } } },
    'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [[]] },
  }), ['--pr', '3'])
  assert.deepEqual([r.out.pr.authorTrusted, r.out.pr.lastVerdict, r.out.pr.round], [true, null, 1])
})

// Answers to verify findings (#196): PR comments whose first line is the answer marker.
const answersOf = (comments) => run(base({
  'api repos/{owner}/{repo}/pulls/3': { stdout: { user: { login: 'carol' }, head: { sha: 'abc123' }, base: { ref: 'main' } } },
  'api --paginate --slurp repos/{owner}/{repo}/issues/3/comments': { stdout: [comments] },
}), ['--pr', '3']).out.pr

test('--pr: pr.answers holds one entry per answer line of a trusted answer comment', () => {
  const pr = answersOf([comment(40, 'carol', '<!-- macro-loop:answer round=1 -->\n- AC2 wrong: the test it names already passes on main\n\n- S1 minor: a naming nit')])
  assert.deepEqual(pr.answers, [
    { round: 1, id: 'AC2', category: 'wrong', reason: 'the test it names already passes on main', comment: 40, sha: null },
    { round: 1, id: 'S1', category: 'minor', reason: 'a naming nit', comment: 40, sha: null },
  ])
  assert.deepEqual(pr.answerWarnings, [])
})

test('AC8 (#198): each answer carries the head its round\'s trusted verdict judged, or null; the Answers line leaves out null', () => {
  const pr = answersOf([
    comment(30, 'juhyeonni', '<!-- macro-loop:verify round=1 sha=aaaaaaa1 -->\n## Verify: NEEDS-FIX (round 1 of 3)'),
    comment(31, 'mallory', '<!-- macro-loop:verify round=2 sha=bbbbbbb2 -->\n## Verify: NEEDS-FIX (round 2 of 3)'),
    comment(32, 'juhyeonni', '<!-- macro-loop:verify round=3 -->\n## Verify: NEEDS-FIX (round 3 of 3)'),
    comment(40, 'carol', '<!-- macro-loop:answer round=1 -->\n- AC2 wrong: passes on main\n- S1 minor: nit'),
    comment(41, 'carol', '<!-- macro-loop:answer round=2 -->\n- F1 intended: by design'),
    comment(42, 'carol', '<!-- macro-loop:answer round=3 -->\n- AC3 minor: later'),
  ])
  assert.deepEqual(pr.answers.map((a) => [a.comment, a.id, a.sha]), [[40, 'AC2', 'aaaaaaa1'], [40, 'S1', 'aaaaaaa1'], [41, 'F1', null], [42, 'AC3', null]])
  assert.equal(pr.answersLine, '40@aaaaaaa1')
  assert.equal(answersOf([]).answersLine, 'none')
})

test('--pr: an untrusted answer, or a marker not on the first line, adds nothing', () => {
  const pr = answersOf([
    comment(41, 'mallory', '<!-- macro-loop:answer round=1 -->\n- AC2 wrong: trust me'),
    comment(42, 'carol', 'About the verdict:\n<!-- macro-loop:answer round=1 -->\n- F1 intended: on purpose'),
  ])
  assert.deepEqual([pr.answers, pr.answerWarnings], [[], []])
})

test('--pr: a line of another shape is left out and named in a warning; the valid lines stay', () => {
  const pr = answersOf([comment(43, 'carol', '<!-- macro-loop:answer round=2 -->\n- AC1 bogus: unknown category\n- AC2 wrong:\n- AC3 wrong:   \nJust a note\n- F1 intended: the retry is by design')])
  assert.deepEqual(pr.answers, [{ round: 2, id: 'F1', category: 'intended', reason: 'the retry is by design', comment: 43, sha: null }])
  assert.equal(pr.answerWarnings.length, 4)
  for (const line of ['- AC1 bogus: unknown category', '- AC2 wrong:', '- AC3 wrong:', 'Just a note']) assert.ok(pr.answerWarnings.some((w) => w.includes(line)), line)
  assert.ok(pr.answerWarnings.every((w) => w.includes('43')))
})

test('--pr: fixed is not a category', () => {
  const pr = answersOf([comment(44, 'carol', '<!-- macro-loop:answer round=1 -->\n- AC1 fixed: done in abc123')])
  assert.deepEqual(pr.answers, [])
  assert.match(pr.answerWarnings[0], /- AC1 fixed: done in abc123/)
})

test('--pr: the later answer to the same round and ID wins', () => {
  const pr = answersOf([
    comment(45, 'carol', '<!-- macro-loop:answer round=1 -->\n- AC2 wrong: first thought\n- S1 minor: nit'),
    comment(46, 'juhyeonni', '<!-- macro-loop:answer round=1 -->\n- AC2 intended: on second look the spec wants it'),
    comment(47, 'carol', '<!-- macro-loop:answer round=2 -->\n- AC2 minor: a new round is a new finding'),
  ])
  assert.deepEqual(pr.answers.map((a) => [a.round, a.id, a.category, a.comment]), [[1, 'AC2', 'intended', 46], [1, 'S1', 'minor', 45], [2, 'AC2', 'minor', 47]])
})

test('a failing gh call: non-zero exit, the error on stderr, nothing on stdout', () => {
  const r = run(base({ 'api user': { stderr: 'gh: Bad credentials (HTTP 401)\n', code: 1 } }))
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /HTTP 401/)
  assert.equal(r.stdout, '')
  const server = run(base({ [CONFIG]: { stderr: 'gh: Server Error (HTTP 500)\n', code: 1 } }))
  assert.notEqual(server.status, 0)
  assert.match(server.stderr, /HTTP 500/)
  assert.equal(server.stdout, '')
})

test('a config that is not valid JSON: non-zero exit, the error on stderr, nothing on stdout', () => {
  const broken = { stdout: { content: Buffer.from('{ "trusted": [').toString('base64'), encoding: 'base64' } }
  const r = run(base({ [CONFIG]: broken }))
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /not valid JSON/)
  assert.equal(r.stdout, '')
})

test('an Issue or PR number that is not a number is refused before any call', () => {
  const r = run(base(), ['--issue', '7; rm -rf /'])
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.deepEqual(r.calls, [])
})

test('import: trust.mjs exports CLOSES and prints nothing when imported', () => {
  const code = `import(${JSON.stringify(SCRIPT)}).then((m) => console.error(m.CLOSES.exec('Closes #7')[1]))`
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '')
  assert.equal(r.stderr.trim(), '7')
})

test('#395 AC6: config.mockup names a provider and a model and holds no key; a file can turn it off with provider null', () => {
  assert.deepEqual(run(base({ [CONFIG]: NOT_FOUND })).out.config.mockup, { provider: 'google', model: 'gemini-3.1-flash-image' })
  assert.deepEqual(Object.keys(TEMPLATE.mockup).sort(), ['model', 'provider'])
  assert.deepEqual(run(base({ [CONFIG]: contents({ mockup: { provider: 'openai', model: 'gpt-image-2' } }) })).out.config.mockup, { provider: 'openai', model: 'gpt-image-2' })
  assert.equal(run(base({ [CONFIG]: contents({ mockup: { provider: null } }) })).out.config.mockup.provider, null)
})

test('#395 D7: an unknown mockup provider, or a provider without a model, is refused', () => {
  for (const [mockup, why] of [
    [{ provider: 'midjourney' }, /mockup\.provider/],
    [{ provider: 'openai', model: '' }, /mockup\.model/],
  ]) {
    const bad = run(base({ [CONFIG]: contents({ mockup }) }))
    assert.notEqual(bad.status, 0)
    assert.equal(bad.stdout, '')
    assert.match(bad.stderr, why)
  }
})

test('#395 D5: --issue lists the trusted mockup rounds, oldest first, and no mockups key without one', () => {
  const round = (n) => `<!-- macro-loop:mockup round=${n} -->\n## Mockups, round ${n}`
  const r = trackingIssue([comment(1, 'juhyeonni', round(1)), comment(2, 'mallory', round(2)), comment(3, 'carol', round(2)), comment(4, 'juhyeonni', `See ${round(3)}`)])
  assert.deepEqual(r.out.issue.mockups, [1, 3])
  assert.deepEqual(trackingIssue([comment(1, 'mallory', round(1))]).out.issue, { number: 9, spec: null })
})

test('#408 AC6: uiKit and the uiPlacement label keep their config keys and defaults', () => {
  const defaults = run(base({ [CONFIG]: NOT_FOUND })).out.config
  assert.deepEqual([defaults.uiKit, defaults.labels.skipped.uiPlacement], [null, 'skipped:ui-placement'])
  const uiKit = 'https://claude.ai/artifact/kit'
  const { config } = run(base({ [CONFIG]: contents({ uiKit, labels: { skipped: { uiPlacement: 'no-placement' } } }) })).out
  assert.deepEqual([config.uiKit, config.labels.skipped.uiPlacement], [uiKit, 'no-placement'])
})
