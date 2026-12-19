import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { register } from '../../plugins/baton/hooks/mod.mjs'

const README = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/baton/README.md')
const OLD = '/h/2026-01-01-0900-old.md'
const NEW = '/h/2026-01-02-0900-new.md'
const OTHER = '/h/2026-01-02-0901-other-session.md'
const ANSWER = `Saved to ${NEW}`

const harness = ({ after = [NEW, OLD], load = async () => ({ id: 's2' }), run = async () => ({}), surfaces = ['terminal'] } = {}) => {
  const hooks = {}
  register((event, ...rest) => {
    const fn = rest.at(-1)
    const matcher = rest.length > 1 ? rest[0] : {}
    const matches = (e) => Object.entries(matcher).every(([k, v]) => e[k] === v)
    ;(hooks[event] ??= []).push(($, e, next) => (matches(e) ? fn($, e, next) : next(e)))
  })
  const calls = []
  const logs = []
  const timers = []
  let listings = 0
  const $ = {
    plugin: { root: '/plugin' },
    process: {
      run: async () => ({ exitCode: 0, stdout: (listings++ ? after : [OLD]).map((f) => `${f}\t# Handoff\tmain\n`).join('') }),
    },
    session: {
      usage: async () => ({ context: { percent: 10 } }),
      surfaces: async () => surfaces,
      load: (input) => (calls.push(['load', input]), load()),
    },
    command: { run: (input) => (calls.push(['run', input]), run()) },
    clock: { after: (_, fn) => timers.push(fn) },
    ui: { log: (t) => logs.push(t), toast: () => {}, status: () => {}, ask: () => assert.fail('asked') },
  }
  const fire = async (event, e) => {
    for (const hook of hooks[event] ?? []) await hook($, e, async () => ({}))
  }
  const type = async (command, args = '') => {
    await fire('command.run', { command, args })
    await fire('prompt.submit', { text: `/${command} ${args}`, command: { name: command, args } })
  }
  const start = (turnId) => fire('turn.start', { text: '', turnId })
  const end = async (turnId, { reason = 'answer', answer = ANSWER } = {}) => {
    await fire('turn.complete', { turnId, reason, answer })
  }
  const settle = async () => {
    while (timers.length) await timers.shift()()
  }
  const relay = async (args, ending) => {
    await type('baton:relay', args)
    await start('t1')
    await end('t1', ending)
    await settle()
  }
  return { calls, logs, fire, type, start, end, settle, relay }
}

const cleared = (args) => [
  ['load', { messages: [] }],
  ['run', { command: 'baton:pickup', args }],
]

test('clears once, then picks up the file just written', async () => {
  const { relay, calls, logs } = harness()
  await relay()
  assert.deepEqual(calls, cleared(NEW))
  assert.deepEqual(logs, [])
})

test('takes the file the answer names, not one another session wrote meanwhile', async () => {
  const { relay, calls } = harness({ after: [OTHER, NEW, OLD] })
  await relay()
  assert.deepEqual(calls, cleared(NEW))
})

test('passes pop on to the pickup only when it was given first', async () => {
  for (const [args, expected] of [['pop', `${NEW} pop`], ['pop keep the API notes', `${NEW} pop`], ['keep the popup fix', NEW]]) {
    const { relay, calls } = harness()
    await relay(args)
    assert.deepEqual(calls, cleared(expected))
  }
})

test('keeps the conversation when the relay was stopped', async () => {
  const { relay, calls, logs } = harness()
  await relay('', { reason: 'aborted' })
  assert.deepEqual(calls, [])
  assert.match(logs.join(), /was stopped/)
})

test('keeps the conversation when no new file was written', async () => {
  const { relay, calls, logs } = harness({ after: [OLD] })
  await relay('', { answer: `See ${OLD}` })
  assert.deepEqual(calls, [])
  assert.match(logs.join(), /no new handoff file/)
})

test('keeps the conversation when another prompt came in during or right after the turn', async () => {
  const during = harness()
  await during.type('baton:relay')
  await during.start('t1')
  await during.fire('prompt.submit', { text: 'wait', turnId: 't1' })
  await during.end('t1')
  await during.settle()

  const after = harness()
  await after.type('baton:relay')
  await after.start('t1')
  await after.end('t1')
  await after.fire('prompt.submit', { text: 'wait' })
  await after.settle()

  for (const { calls, logs } of [during, after]) {
    assert.deepEqual(calls, [])
    assert.match(logs.join(), /another prompt came in/)
  }
})

test('a handoff turn and a plain turn never clear', async () => {
  const { type, start, end, settle, calls, logs } = harness()
  await type('baton:handoff')
  await start('t1')
  await end('t1')
  await start('t2')
  await end('t2')
  await settle()
  assert.deepEqual(calls, [])
  assert.deepEqual(logs, [])
})

test('a finished relay does not clear again on the next turn', async () => {
  const { relay, start, end, settle, calls } = harness()
  await relay()
  await start('t2')
  await end('t2')
  await settle()
  assert.equal(calls.length, 2)
})

test('shows the commands to type when the conversation cannot be cleared', async () => {
  const refusals = [async () => { throw new Error('no') }, async () => ({ skip: 'on hold' })]
  for (const load of refusals) {
    for (const [args, expected] of [['', NEW], ['pop', `${NEW} pop`]]) {
      const { relay, calls, logs } = harness({ load })
      await relay(args)
      assert.deepEqual(calls.map(([name]) => name), ['load'])
      assert.ok(logs.join().endsWith(`Type /clear, then /baton:pickup ${expected}`), logs.join())
    }
  }
})

test('outside the terminal it shows the commands before the turn ends, without trying to clear', async () => {
  for (const surfaces of [[], ['desktop']]) {
    const { type, start, end, calls, logs } = harness({ surfaces })
    await type('baton:relay', 'pop')
    await start('t1')
    await end('t1')
    assert.deepEqual(calls, [])
    assert.ok(logs.join().endsWith(`Type /clear, then /baton:pickup ${NEW} pop`), logs.join())
  }
})

test('shows the pickup command when only the pickup fails', async () => {
  const { relay, logs } = harness({ run: async () => { throw new Error('no') } })
  await relay()
  assert.ok(logs.join().endsWith(`Type /baton:pickup ${NEW}`), logs.join())
})

test('the README describes the relay and drops the old promise', () => {
  const text = readFileSync(README, 'utf8')
  assert.match(text, /`\/baton:relay`/)
  assert.doesNotMatch(text, /Nothing runs `\/clear`/)
})
