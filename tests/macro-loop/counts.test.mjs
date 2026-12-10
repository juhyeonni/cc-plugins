import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, autonomyLine, childrenOf, combine, commentBody, parseCounts, ROUNDS, sessionCounts, sessionKey } from '../../plugins/macro-loop/scripts/counts.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = join(ROOT, 'plugins/macro-loop/scripts/counts.mjs')
const CWD = '/home/someone/secret-project'

const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString()
const user = (minute, content, over = {}) => ({ type: 'user', timestamp: at(minute), cwd: CWD, message: { content }, ...over })
const human = (minute, text) => user(minute, text, { origin: { kind: 'human' } })
const invoke = (minute) => human(minute, '<command-message>macro-loop:goal</command-message>\n<command-name>/macro-loop:goal</command-name>')
const notify = (minute) => user(minute, '<task-notification>done?</task-notification>', { origin: { kind: 'task-notification' } })
const says = (minute, text) => ({ type: 'assistant', timestamp: at(minute), cwd: CWD, message: { content: [{ type: 'text', text }] } })
const calls = (minute, id, name = 'Bash', input = {}) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'tool_use', id, name, input }] } })
const result = (minute, id, source = 'config') => user(minute, [{ type: 'tool_result', tool_use_id: id, content: 'ok' }], { permissionDecision: { decision: 'accept', source } })
const allowed = (minute, id) => [calls(minute, id), result(minute, id, 'user_temporary')]
const round = (minute, name) => says(minute, `Shall we go on?\n\nMacro-loop round: ${name}`)
const queued = (minute, text) => ({ type: 'attachment', timestamp: at(minute), attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: text } })
const interview = [invoke(10), round(11, 'interview'), human(12, 'ship the widget')]

test('AC1: machine turns and everything before the goal invocation are left out', () => {
  const main = [
    human(0, 'unrelated talk'),
    says(1, 'Which one?'),
    human(2, 'the first'),
    ...interview,
    notify(20),
    user(21, '<system-reminder>x</system-reminder>', { isMeta: true }),
    user(22, 'summary of the talk', { isCompactSummary: true }),
    user(23, '<local-command-stdout>ok</local-command-stdout>'),
    user(24, [{ type: 'text', text: '[Request interrupted by user]' }]),
    user(25, 'another session says hi', { origin: { kind: 'peer' } }),
    says(40, 'Done.'),
  ]
  const r = sessionCounts('s1', configWith('s1', lines(main)), [12])
  assert.deepEqual([r.messages, r.questions, r.minutes], [2, 0, 30])
})

test('AC1: a message typed while the run works, and an answered question, are human messages', () => {
  const main = [
    ...interview,
    calls(13, 'q', 'AskUserQuestion', { questions: [{ question: 'Which?\nMacro-loop round: interview' }] }),
    result(14, 'q', 'user_temporary'),
    queued(15, 'also the docs'),
  ]
  const r = analyze(main, [], [12])
  assert.deepEqual([r.messages, r.questions], [4, 0])
})

test('AC2: what happens inside a round or at the merge is no intervention', () => {
  const main = [
    ...interview,
    round(13, 'child list'),
    human(14, 'yes'),
    round(15, 'questions'),
    ...allowed(16, 'p1'),
    human(17, 'yes'),
    round(30, 'merge'),
    notify(31),
    human(32, 'merged'),
    says(33, 'At the limit.\n**Macro-loop round: stop**'),
  ]
  const r = analyze(main, [], [12, 13])
  assert.deepEqual(r.children, { 12: 'no', 13: 'no' })
  assert.equal(r.questions, 0)
})

test('AC2: a question, a message and a permission decision outside a round are interventions', () => {
  const asked = analyze([...interview, says(13, 'Macro-loop work: #12\nWhich name?'), human(14, 'foo')], [], [12, 13])
  assert.deepEqual([asked.questions, asked.children], [1, { 12: 'yes', 13: 'no' }])
  const tool = analyze([...interview, says(13, 'Macro-loop work: #12'), calls(14, 'q', 'AskUserQuestion', { questions: [{ question: 'Which?' }] })], [], [12])
  assert.deepEqual([tool.questions, tool.children], [1, { 12: 'yes' }])
  const message = analyze([...interview, says(13, 'Macro-loop work: #13'), queued(14, 'stop that')], [], [12, 13])
  assert.deepEqual(message.children, { 12: 'no', 13: 'yes' })
  const permission = analyze([...interview, says(13, 'Macro-loop work: #12'), ...allowed(14, 'p')], [], [12])
  assert.deepEqual(permission.children, { 12: 'yes' })
})

test('AC2: a run with no round marks cannot tell questions and interventions', () => {
  const r = analyze([invoke(0), says(1, 'What is it for?'), human(2, 'x')], [], [12])
  assert.deepEqual([r.messages, r.questions, r.children], [2, 'cannot tell', { 12: 'cannot tell' }])
})

test('AC2: goal marks every round the script knows', () => {
  const skill = readFileSync(join(ROOT, 'plugins/macro-loop/skills/goal/SKILL.md'), 'utf8')
  assert.match(skill, /Macro-loop round: /)
  for (const name of ROUNDS) assert.match(skill, new RegExp(`\`(Macro-loop round: )?${name}\``))
})

test('AC3: an intervention in one child marks it yes, in shared work each of those cannot tell', () => {
  const one = analyze([...interview, says(13, 'Macro-loop work: #12'), human(14, 'hm'), says(15, 'Macro-loop work: #13'), says(16, 'ok')], [], [12, 13])
  assert.deepEqual(one.children, { 12: 'yes', 13: 'no' })
  const some = analyze([...interview, says(13, 'Macro-loop work: #12 #13'), human(14, 'hm')], [], [12, 13, 14])
  assert.deepEqual(some.children, { 12: 'cannot tell', 13: 'cannot tell', 14: 'no' })
  const all = analyze([...interview, says(13, 'Macro-loop work: #12'), human(14, 'hm'), says(15, 'Macro-loop work: shared'), human(16, 'hm')], [], [12, 13])
  assert.deepEqual(all.children, { 12: 'yes', 13: 'cannot tell' })
})

test('AC3: a permission a person gave inside a subagent counts for the work under way then', () => {
  const side = [calls(14, 's'), result(15, 's', 'user_permanent')]
  const r = analyze([...interview, says(13, 'Macro-loop work: #12'), says(30, 'Macro-loop work: #13')], side, [12, 13])
  assert.deepEqual(r.children, { 12: 'yes', 13: 'no' })
})

test('AC4: records a resumed session repeats are counted once, by the session that posted them', () => {
  const first = [...interview, says(13, 'Macro-loop work: #12'), human(14, 'hm')].map((r, i) => ({ ...r, uuid: `u${i}` }))
  const later = [says(20, 'Macro-loop work: #13'), human(21, 'and this')].map((r, i) => ({ ...r, uuid: `v${i}` }))
  const config = configWith('s1', lines(first))
  writeFileSync(join(config, 'projects', 'p', 's2.jsonl'), lines([...first.map((r) => ({ ...r, session_id: 's1' })), ...later]))
  const posted = sessionCounts('s2', config, [12, 13], new Set([sessionKey('s1')]))
  assert.deepEqual([posted.messages, posted.minutes, posted.children], [1, 1, { 12: 'no', 13: 'yes' }])
  const alone = sessionCounts('s2', config, [12, 13])
  assert.deepEqual([alone.messages, alone.minutes, alone.children], [4, 11, { 12: 'yes', 13: 'yes' }])
})

const session = (messages, children) => parseCounts(commentBody('0123456789ab', { messages, questions: 1, minutes: 5, children }))

test('AC4: sessions are summed and each child keeps yes over cannot tell over no', () => {
  const total = combine([session(2, { 12: 'no', 13: 'cannot tell', 14: 'yes' }), session(3, { 12: 'no', 13: 'no', 14: 'cannot tell' })], [12, 13, 14, 15])
  assert.deepEqual(total, { messages: 5, questions: 2, minutes: 10, children: { 12: 'no', 13: 'cannot tell', 14: 'yes', 15: 'cannot tell' } })
  const unknown = combine([session(2, { 12: 'no' }), session('cannot tell', { 12: 'no' })], [12])
  assert.equal(unknown.messages, 'cannot tell')
  assert.equal(combine([parseCounts('<!-- macro-loop:counts session=x -->')], [12]).children[12], 'cannot tell')
})

test('AC5: the score is the PASS children with no intervention, over every child', () => {
  const totals = { messages: 4, questions: 0, minutes: 50, children: { 1: 'no', 2: 'no', 3: 'yes', 4: 'cannot tell' } }
  assert.equal(
    autonomyLine(totals, [1, 3, 4]),
    'Autonomy: 1/4 children (1 cannot tell) · human messages: 4 · agent questions: 0 · minutes: 50 · manual edits: cannot tell',
  )
  assert.deepEqual(childrenOf('- [ ] #1\n- [x] #2\nsee #3\n- not a child'), [1, 2])
})

function configWith(id, text) {
  const dir = mkdtempSync(join(tmpdir(), 'counts-'))
  mkdirSync(join(dir, 'projects', 'p'), { recursive: true })
  writeFileSync(join(dir, 'projects', 'p', `${id}.jsonl`), text)
  return dir
}

const lines = (records) => records.map((r) => JSON.stringify(r)).join('\n') + '\n'
const NOTHING = { messages: 'cannot tell', questions: 'cannot tell', minutes: 'cannot tell', children: { 12: 'cannot tell' } }

test('AC6: no session id, no transcript, an unreadable line or no invocation cannot be told', () => {
  const config = configWith('s1', `${lines(interview)}{broken\n`)
  assert.deepEqual(sessionCounts(undefined, config, [12]), NOTHING)
  assert.deepEqual(sessionCounts('gone', config, [12]), NOTHING)
  assert.deepEqual(sessionCounts('s1', config, [12]), NOTHING)
  assert.deepEqual(sessionCounts('s2', configWith('s2', lines([human(0, 'hello')])), [12]), NOTHING)
})

test('AC6: an input of unknown origin, or no permission data, never reads as no', () => {
  const unknown = analyze([...interview, user(13, 'who sent this')], [], [12])
  assert.deepEqual([unknown.messages, unknown.children[12]], ['cannot tell', 'cannot tell'])
  const bare = user(14, [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }])
  assert.equal(analyze([...interview, calls(13, 't'), bare], [], [12]).children[12], 'cannot tell')
})

// The CLI, with a stand-in for `gh`.
const STUB = `#!/usr/bin/env node
const r = JSON.parse(require('fs').readFileSync(process.env.GH_STUB, 'utf8'))[process.argv.slice(2).join(' ')]
if (!r) process.exit(99)
process.stdout.write(JSON.stringify(r))
`

function cli(comments) {
  const id = 'aaaaaaaa-1111-2222-3333-444444444444'
  const config = configWith(id, lines([...interview, says(13, 'Macro-loop work: #13'), human(14, 'a private remark'), says(20, 'Done.')]))
  mkdirSync(join(config, 'bin'))
  writeFileSync(join(config, 'bin', 'gh'), STUB)
  chmodSync(join(config, 'bin', 'gh'), 0o755)
  const responses = {
    'api user': { login: 'carol' },
    'api repos/{owner}/{repo}': { owner: { login: 'carol', type: 'User' }, default_branch: 'main' },
    'api repos/{owner}/{repo}/contents/.github/macro-loop.json': { content: Buffer.from('{}').toString('base64') },
    'api repos/{owner}/{repo}/issues/9': { body: '- [x] #12\n- [x] #13' },
    'api --paginate --slurp repos/{owner}/{repo}/issues/9/comments': [comments],
  }
  writeFileSync(join(config, 'stub.json'), JSON.stringify(responses))
  const out = join(config, 'counts.md')
  const env = { PATH: `${join(config, 'bin')}:${dirname(process.execPath)}`, GH_STUB: join(config, 'stub.json'), CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_SESSION_ID: id }
  const r = spawnSync(process.execPath, [SCRIPT, '--issue', '9', '--out', out], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return { id, config, stdout: r.stdout, out: JSON.parse(r.stdout), body: readFileSync(out, 'utf8') }
}

const comment = (id, login, body) => ({ id, user: { login }, body })
const counts = (key, messages, value) => commentBody(key, { messages, questions: 0, minutes: 1, children: { 12: value, 13: 'no' } })

test('AC4, AC7: only trusted counts are summed, its own comment is replaced, and nothing private is posted', () => {
  const own = sessionKey('aaaaaaaa-1111-2222-3333-444444444444')
  const r = cli([
    comment(1, 'carol', '<!-- macro-loop:record child=12 -->\nVerdict: PASS'),
    comment(2, 'carol', '<!-- macro-loop:record child=13 -->\nVerdict: PASS'),
    comment(3, 'carol', counts(own, 100, 'yes')),
    comment(4, 'carol', counts('0123456789ab', 5, 'no')),
    comment(5, 'mallory', counts('ba9876543210', 50, 'yes')),
  ])
  assert.deepEqual(r.out, {
    comment: 3,
    children: { 12: 'no', 13: 'yes' },
    line: 'Autonomy: 1/2 children (0 cannot tell) · human messages: 8 · agent questions: 0 · minutes: 11 · manual edits: cannot tell',
  })
  assert.match(r.body, new RegExp(`^<!-- macro-loop:counts session=${own} -->\\nHuman messages: 3\\n`))
  for (const secret of [r.id, 'private remark', 'ship the widget', CWD, r.config]) {
    assert.equal(r.body.includes(secret), false, secret)
    assert.equal(r.stdout.includes(secret), false, secret)
  }
})
