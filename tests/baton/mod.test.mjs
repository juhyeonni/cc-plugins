import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const MOD = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/baton/hooks/mod.mjs')

// A fresh module per test: the mod keeps its "already told" flag in module memory.
let n = 0
const harness = async (percents) => {
  const { register, hint } = await import(`${pathToFileURL(MOD).href}?t=${n++}`)
  let handler
  register((event, fn) => event === 'turn.complete' && (handler = fn))
  const calls = { status: [], toast: [] }
  const queue = [...percents]
  const $ = {
    session: { usage: async () => ({ context: { percent: queue.shift() } }) },
    ui: { status: (t) => calls.status.push(t), toast: (t) => calls.toast.push(t) },
  }
  const turn = (e = {}) => handler($, e, async (x) => ({ text: 'ok' }))
  return { turn, calls, hint, handler }
}

test('stays silent below the limit', async () => {
  const { turn, calls } = await harness([69])
  await turn()
  assert.deepEqual(calls.status, [undefined])
  assert.deepEqual(calls.toast, [])
})

test('pins the line every turn above the limit and toasts once', async () => {
  const { turn, calls, hint } = await harness([71, 75])
  await turn()
  await turn()
  assert.deepEqual(calls.status, [hint(71), hint(75)])
  assert.deepEqual(calls.toast, [hint(71)])
})

test('clears the line and toasts again after the context drops', async () => {
  const { turn, calls, hint } = await harness([80, 5, 90])
  await turn()
  await turn()
  await turn()
  assert.deepEqual(calls.status, [hint(80), undefined, hint(90)])
  assert.equal(calls.toast.length, 2)
})

test('ignores a subagent turn', async () => {
  const { turn, calls } = await harness([99])
  await turn({ agentId: 'x' })
  assert.deepEqual(calls, { status: [], toast: [] })
})

test('a failing usage call leaves the answer untouched', async () => {
  const { handler } = await harness([])
  const $ = { session: { usage: async () => { throw new Error('no') } }, ui: {} }
  assert.deepEqual(await handler($, {}, async () => ({ text: 'ok' })), { text: 'ok' })
})

test('the line suggests the relay first, then the handoff', async () => {
  const { hint } = await harness([])
  const text = hint(71)
  assert.ok(text.includes('/baton:relay') && text.indexOf('/baton:relay') < text.indexOf('/baton:handoff'))
})
