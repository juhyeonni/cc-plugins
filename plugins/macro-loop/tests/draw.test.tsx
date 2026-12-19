// The band drawn through the engine from real-shaped events (#108). Run with
// `claude plugin test plugins/macro-loop`; the pure rules are in tests/macro-loop/band.test.mjs.
import { expect, mock, test } from 'claude-code/testing'

const PLUGIN = 'macro-loop'
const SESSION = { surface: 'terminal', isInteractive: true, cwd: '/work' } as const
const PROPS = {
  hasSurvey: false,
  isWorking: false,
  maxRows: 20,
  bodyColumns: 115,
  scroll: { offset: 0, bodyRows: 19 },
  view: {},
}
const BAND = {
  component: 'AbovePrompt',
  surface: 'terminal',
  requestId: 'band',
  viewport: { columns: 120, rows: 40, isFullscreen: false },
  props: PROPS,
} as const
const stageOut = (stage: string, why = '') => JSON.stringify({ stage, why, gate: true }) + '\n'
const TRUST_OUT = JSON.stringify({
  configFile: null, config: {}, trusted: ['o'],
  pr: { number: 109, closes: 12, head: 'a1b2c3d4', lastVerdict: 777, lastVerdictResult: 'PASS', lastVerdictSha: null, round: 2 },
  issue: { number: 12, spec: 555 },
}) + '\n'
const EXECUTE_OUT = JSON.stringify({
  base: 'main',
  run: [
    { number: 12, stage: 'implement', why: 'a spec and no PR', ui: null, prAuthor: null, start: 'implement' },
    { number: 13, stage: 'verify', why: 'no verdict for the head', ui: null, prAuthor: null, start: 'verify' },
  ],
  left: [{ number: 14, stage: 'grilling', reason: 'stage grilling needs a person: no spec' }],
}) + '\n'
const bashOut = (command: string) => {
  if (/execute\.mjs.*--report/.test(command)) return '| Issue | Implement |\n'
  if (/execute\.mjs/.test(command)) return EXECUTE_OUT
  if (/trust\.mjs/.test(command)) return TRUST_OUT
  return stageOut(/--issue 101/.test(command) ? 'wait' : 'merge')
}

// The engine beneath the plugin: its clock, surfaces, own drawing, a Bash that answers
// stage.mjs (merge for #12, wait for #101, or what `stages` says for an Issue) and trust.mjs,
// and the host's `git remote get-url origin` (none by default).
async function setup($: any, on: any, remote = '', runs: unknown[] = [], stages: Record<number, string> = {}) {
  const clock = mock.clock(on)
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: SESSION.cwd }))
  on('skill.prompt', (_$: any, e: any) => ({ text: e.text }))
  on('tool.check', () => ({ decision: 'allow' }))
  on('ui.render', () => ({ type: 'Text', children: [''] }))
  on('process.run', (_$: any, e: any) => {
    // records.mjs, which hooks/mode.mjs runs at the start, has its own test.
    if (e.argv[0] === 'node') return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    runs.push({ argv: [...e.argv], cwd: e.init?.cwd })
    return { value: remote
      ? { exitCode: 0, stdout: `${remote}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
      : { exitCode: 2, stdout: '', stderr: 'error: No such remote', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', { tool: 'Bash' }, (_$: any, e: any) => ({
    result: {
      stdout: /--issue/.test(e.command) && stages[Number(/--issue (\d+)/.exec(e.command)?.[1])]
        || (/--issue 26/.test(e.command) ? stageOut('goal', '1 of 3 children done') : bashOut(e.command)),
      stderr: '',
      interrupted: false,
    },
  }))
  on('tool.call', { tool: 'Agent' }, (_$: any, e: any) => ({
    result: { status: 'async_launched', agentId: e.description, description: e.description, prompt: e.prompt, outputFile: '/tmp/a' },
  }))
  on('agent.spawn', () => ({ model: 'm', agentId: 'w1' }))
  on('turn.start', (_$: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_$: any, e: any) => ({ text: e.answer }))
  await $.session.start(SESSION)
  return clock
}

const mount = ($: any, surface: 'terminal' | 'desktop', isWorking = false) =>
  $.ui.mount({ ...BAND, plugin: PLUGIN, surface, props: { ...PROPS, isWorking } })
const cell = async (ui: any, key: string) => (await ui.find({ key }))?.text

test('the band follows goal on every surface that draws it', async ($, on) => {
  await setup($, on)

  const fresh = await mount($, 'terminal')
  expect(await fresh.find({ key: 'r0' })).toBeUndefined()
  await fresh.unmount()

  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mount($, surface)
    expect(await cell(ui, 'r0-symbol')).toBe('◆')
    expect(await cell(ui, 'r0-number')).toBe('#12')
    expect(await cell(ui, 'r0-track')).toBe('●●●●●◐')
    expect(await cell(ui, 'r0-stage')).toBe('merge')
    expect(await cell(ui, 'r0-action')).toBe('needs your merge')
    await ui.unmount()

    const working = await mount($, surface, true)
    expect(await cell(working, 'r0-symbol')).toBe('▶')
    expect(await working.find({ key: 'r0-action' })).toBeUndefined()
    await working.unmount()
  }
})

test('each Issue of the session gets its own row, the current one first', async ($, on) => {
  await setup($, on)

  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })
  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 101' })

  const ui = await mount($, 'terminal')
  expect(await cell(ui, 'r0-number')).toBe('#101')
  expect(await cell(ui, 'r0-symbol')).toBe('◇')
  expect(await cell(ui, 'r0-action')).toBe('waits for the requester')
  expect(await cell(ui, 'r1-number')).toBe('#12')
  expect(await cell(ui, 'r1-action')).toBe('needs your merge')
  await ui.unmount()
})

test('the elapsed time moves on the timer alone', async ($, on) => {
  const clock = await setup($, on)

  await $.skill.prompt({ skill: 'macro-loop:verify', text: '' })
  const ui = await mount($, 'terminal', true)
  expect(await cell(ui, 'r0-time')).toBe('0m')

  await clock.advance(60_000)
  expect(await cell(ui, 'r0-time')).toBe('1m')
  await ui.unmount()

  const again = await mount($, 'terminal', true)
  expect(await cell(again, 'r0-time')).toBe('1m')
  await again.unmount()
})

test('a drawn band links the Issue and each document seen, on the remote read once', async ($, on) => {
  const runs: unknown[] = []
  await setup($, on, 'git@github.com:o/r.git', runs)

  await $.skill.prompt({ skill: 'macro-loop:verify', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/trust.mjs" --pr 109' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })

  const ui = await mount($, 'terminal')
  expect(await cell(ui, 'r0-action')).toBe('needs your merge')
  const links = await ui.findAll({ type: 'Link' })
  expect(links.map((l: any) => l.props.href)).toEqual([
    'https://github.com/o/r/issues/12',
    'https://github.com/o/r/issues/12#issuecomment-555',
    'https://github.com/o/r/pull/109',
    'https://github.com/o/r/pull/109#issuecomment-777',
  ])
  expect(links.map((l: any) => l.props.label)).toEqual(['#12', '[Spec]', '[PR#109]', '[Verdict]'])
  // The documents sit at the right edge, past a filler.
  expect(await ui.find({ key: 'r0-fill' })).toBeDefined()
  await ui.unmount()
  expect(runs).toEqual([{ argv: ['git', 'remote', 'get-url', 'origin'], cwd: '/work' }])
})

test('a needs-decision label written under a goal shows its child held until its next stage check', async ($, on) => {
  const stages: Record<number, string> = {
    26: JSON.stringify({ stage: 'goal', why: '0 of 1 children done', gate: true }) + '\n',
    27: stageOut('grilling'),
  }
  await setup($, on, '', [], stages)
  const stageOf = (n: number) => $.tool.call({ tool: 'Bash', command: `node "/x/macro-loop/scripts/stage.mjs" --issue ${n}` })

  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await stageOf(26)
  await stageOf(27)
  await $.tool.call({ tool: 'Bash', command: "gh api -X POST repos/o/r/issues/27/labels -f 'labels[]=needs-decision'" })

  const ui = await mount($, 'terminal')
  expect(await cell(ui, 'r1-number')).toBe('└ #27')
  expect(await cell(ui, 'r1-symbol')).toBe('◆')
  expect(await cell(ui, 'r1-track')).toBe('●◐○○○○')
  expect(await cell(ui, 'r1-stage')).toBe('held')
  expect(await cell(ui, 'r1-action')).toBe('needs your answers')
  expect(await cell(ui, 'r0-action')).toBe('needs your answers')
  await ui.unmount()

  stages[27] = stageOut('implement')
  await stageOf(27)
  const after = await mount($, 'terminal')
  expect(await cell(after, 'r1-stage')).toBe('implement')
  await after.unmount()
})

test('#239 AC5: a run draws each carried Issue as worked on, and none of the left ones', async ($, on) => {
  await setup($, on)

  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/execute.mjs"' })

  for (const isWorking of [true, false]) {
    const ui = await mount($, 'terminal', isWorking)
    for (const [i, n, t] of [[0, '#12', '●●◐○○○'], [1, '#13', '●●●●◐○']]) {
      expect(await cell(ui, `r${i}-symbol`)).toBe('▶')
      expect(await cell(ui, `r${i}-number`)).toBe(n)
      expect(await cell(ui, `r${i}-track`)).toBe(t)
      expect(await cell(ui, `r${i}-stage`)).toBe('running')
    }
    expect(await ui.find({ key: 'r2' })).toBeUndefined()
    await ui.unmount()
  }

  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/execute.mjs" --report /tmp/r.json' })
  const done = await mount($, 'terminal', true)
  expect(await cell(done, 'r0-symbol')).toBe('◆')
  expect(await cell(done, 'r1-symbol')).toBe('◆')
  await done.unmount()
})

test('a goal\'s children draw as a tree, each child\'s number still a link', async ($, on) => {
  await setup($, on, 'git@github.com:o/r.git')

  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 26' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })

  const ui = await mount($, 'terminal')
  expect(await cell(ui, 'r0-track')).toBe('■□□')
  expect(await cell(ui, 'r1-number')).toBe('└ #12')
  const links = await ui.findAll({ type: 'Link' })
  expect(links.map((l: any) => [l.props.label, l.props.href])).toContainEqual(['#12', 'https://github.com/o/r/issues/12'])
  await ui.unmount()
})

test('#409 AC11: goal with an ordinary Issue draws its row and no goal row', async ($, on) => {
  await setup($, on)
  await $.skill.prompt({ skill: 'macro-loop:goal', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })

  const ui = await mount($, 'terminal', true)
  expect(await cell(ui, 'r0-number')).toBe('#12')
  expect(await ui.find({ key: 'r1' })).toBeUndefined()
  await ui.unmount()
})

const VERIFIER = { tool: 'Agent', subagent_type: 'macro-loop:verifier', prompt: 'Axis: spec\nIssue: #12\nHead: a1b2c3d4' }
const REVIEWER = { tool: 'Agent', subagent_type: 'macro-loop:security-reviewer', prompt: 'Axis: security\nBase: origin/main\nHead: a1b2c3d4' }
const ended = ($: any, agentId?: string, reason = 'answer') =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: reason === 'aborted', turnId: `t-${agentId}`, reason, ...(agentId ? { agentId } : {}) })
const first = async ($: any) => {
  const ui = await mount($, 'terminal')
  const out = [await cell(ui, 'r0-symbol'), await cell(ui, 'r0-stage'), await cell(ui, 'r0-action')]
  await ui.unmount()
  return out
}

test('#433 AC1, AC2, AC4: a row follows its verifiers, then the security review', async ($, on) => {
  await setup($, on)
  await $.skill.prompt({ skill: 'macro-loop:verify', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/trust.mjs" --pr 109' })
  for (const id of ['v1', 'v2', 'v3']) await $.tool.call({ ...VERIFIER, description: id })
  await ended($)
  expect(await first($)).toEqual(['▶', 'verify', undefined])

  await ended($, 'v1')
  await ended($, 'v2', 'error')
  expect(await first($)).toEqual(['▶', 'verify', undefined])
  await ended($, 'v3', 'aborted')
  expect(await first($)).toEqual(['◆', 'verify', 'needs your answer above'])

  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/stage.mjs" --issue 12' })
  await $.tool.call({ ...REVIEWER, description: 's1' })
  await ended($)
  expect(await first($)).toEqual(['◆', 'merge', 'needs your merge · review running'])
  await ended($, 's1')
  expect(await first($)).toEqual(['◆', 'merge', 'needs your merge'])
  await $.turn.start({ text: '', turnId: 't', agentId: 's1' })
  expect(await first($)).toEqual(['◆', 'merge', 'needs your merge · review running'])
})

test('#433 AC7: an agent a workflow or another agent starts changes no row', async ($, on) => {
  await setup($, on)
  await $.skill.prompt({ skill: 'macro-loop:verify', text: '' })
  await $.tool.call({ tool: 'Bash', command: 'node "/x/macro-loop/scripts/trust.mjs" --pr 109' })
  await ended($)
  const before = await first($)
  await $.agent.spawn({ subagentType: VERIFIER.subagent_type, prompt: VERIFIER.prompt, description: 'w1' })
  await $.turn.start({ text: VERIFIER.prompt, turnId: 't', agentId: 'w1' })
  await $.tool.call({ ...VERIFIER, description: 'n1', agentId: 'w1' })
  expect(await first($)).toEqual(before)
})
