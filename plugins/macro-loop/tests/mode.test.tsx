// The records row under the status line (hooks/mode.mjs). Run with `claude plugin test plugins/macro-loop`.
import { expect, mock, test } from 'claude-code/testing'

const SESSION = { surface: 'terminal', isInteractive: true, cwd: '/work' } as const
const out = (mode: string | null, differs?: boolean) => JSON.stringify({ mode, source: null, differs, dir: '/work/.macro-loop' }) + '\n'

async function setup($: any, on: any, saved: string | null, exitCode = 0) {
  mock.clock(on)
  on('session.surfaces', () => ({ value: [] }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: SESSION.cwd }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('process.run', () => ({ value: { exitCode, stdout: out(saved), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.render', () => ({ type: 'Text', children: ['mine'] }))
  on('tool.call', { tool: 'Bash' }, (_$: any, e: any) => ({ result: { stdout: /--use/.test(e.command) ? out(/github/.test(e.command) ? 'github' : 'local', /github/.test(e.command)) : 'hi\n', stderr: '', interrupted: false } }))
  await $.session.start(SESSION)
  await new Promise(r => setTimeout(r, 20))
  const draw = async (maxRows = 5) => JSON.stringify(await $.ui.render({ component: 'StatusLine', surface: 'terminal', requestId: 's', viewport: { columns: 120, rows: 40, isFullscreen: false }, props: { text: 'mine', isManaged: false, isWorking: false, maxRows, columns: 120 } }))
  return draw
}

test('the saved mode shows from the start, and a run that uses another one says so (#409 AC8)', async ($: any, on: any) => {
  const draw = await setup($, on, 'local')
  expect(await draw()).toContain('macro-loop: local')
  expect(await draw()).toContain('mine')
  await $.tool.call({ tool: 'Bash', command: 'echo hi' })
  expect(await draw()).toContain('macro-loop: local')
  await $.tool.call({ tool: 'Bash', command: 'node /p/scripts/records.mjs --use github' })
  expect(await draw()).toContain('macro-loop: GitHub (this run)')
  await $.tool.call({ tool: 'Bash', command: 'node /p/scripts/records.mjs --use local' })
  expect(await draw()).toContain('macro-loop: local')
  expect(await draw()).not.toContain('(this run)')
})

test("with one row to spare the person's own status line stays alone", async ($: any, on: any) => {
  const draw = await setup($, on, 'local')
  expect(await draw(1)).not.toContain('macro-loop')
})

test('no choice, or a script that fails, shows no row', async ($: any, on: any) => {
  const draw = await setup($, on, null)
  expect(await draw()).not.toContain('macro-loop')
})
