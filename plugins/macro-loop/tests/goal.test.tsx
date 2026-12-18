// The set_goal tool through the engine (ADR-0023). Run with `claude plugin test plugins/macro-loop`.
import { expect, mock, test } from 'claude-code/testing'

const TOOL = 'mcp__macro-loop__set_goal'

async function setup($: any, on: any) {
  const ran: any[] = []
  mock.clock(on)
  on('session.surfaces', () => ({ value: [] }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('turn.complete', () => ({ text: 'done' }))
  on('command.run', (_$: any, e: any) => {
    ran.push({ command: e.command, args: e.args })
    return { text: '' }
  })
  return ran
}
const end = ($: any, reason = 'answer', agentId?: string) =>
  $.turn.complete({ answer: 'done', reason, turnId: 't', durationMs: 1, ...(agentId ? { agentId } : {}) })

test('an approved condition runs /goal once, after the turn, with the limits added', async ($: any, on: any) => {
  const ran = await setup($, on)
  await $.tool.call({ tool: TOOL, condition: 'AC1 is met' })
  expect(ran.length).toBe(0)
  await end($)
  await end($)
  expect(ran.length).toBe(1)
  expect(ran[0].command).toBe('goal')
  expect(ran[0].args).toContain('AC1 is met')
  expect(ran[0].args).toContain('20 turns')
})

test('an interrupted turn drops the goal', async ($: any, on: any) => {
  const ran = await setup($, on)
  await $.tool.call({ tool: TOOL, condition: 'AC1 is met' })
  await end($, 'aborted')
  await end($)
  expect(ran.length).toBe(0)
})

test('an empty or too long condition sets nothing', async ($: any, on: any) => {
  const ran = await setup($, on)
  await $.tool.call({ tool: TOOL, condition: ' ' })
  await $.tool.call({ tool: TOOL, condition: 'x'.repeat(3501) })
  await end($)
  expect(ran.length).toBe(0)
})
