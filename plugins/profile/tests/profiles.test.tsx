import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'profile',
  component: 'Pane',
  requestId: 'profiles',
  surface: 'terminal',
  props: {
    title: 'Profiles',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const DIR = '/h/.claude/profiles'

const world = (on: any, extra: Record<string, string> = {}) => {
  const files: Record<string, string> = {
    '/h/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'a@m': true, 'off@m': false } }),
    '/cfg/.claude.json': JSON.stringify({ mcpServers: { web: { headers: { key: 'SECRET' } } } }),
    [`${DIR}/minimal.json`]: JSON.stringify({ description: 'Daily', plugins: ['a@m'], settings: { x: 1 } }),
    [`${DIR}/open.json`]: '{}',
    ...extra,
  }
  const versions: Record<string, number> = {}
  const copied: string[] = []
  const toasts: string[] = []
  const opened: any[] = []
  const versionOf = (path: string) => (path in files ? (versions[path] ?? 1) : 0)

  mock.env(on, { HOME: '/h', CLAUDE_CONFIG_DIR: '/cfg', CCM_PROFILE: 'minimal' })
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({
    value: Object.keys(files)
      .filter(p => p.startsWith(`${DIR}/`))
      .map(p => ({ name: p.slice(DIR.length + 1), kind: 'file', size: 1, mtimeMs: 1, isLink: false })),
  }))
  on('fs.read', (_: unknown, e: any) => ({ value: files[e.path] }))
  on('fs.stat', (_: unknown, e: any) => ({
    value: { kind: 'file', size: 1, mtimeMs: 1, isLink: false, version: versionOf(e.path) },
  }))
  on('fs.write', (_: unknown, e: any) => {
    const version = versionOf(e.path)
    if (e.ifVersion !== version) return { value: { isSet: false, version } }
    files[e.path] = e.data ?? e.content ?? e.text
    versions[e.path] = version + 1

    return { value: { isSet: true, version: version + 1 } }
  })
  on('session.id', () => ({ value: 'sid' }))
  on('ui.open', (_: unknown, e: any) => {
    opened.push(e)

    return { value: { isPlaced: true } }
  })
  on('ui.toast', (_: unknown, e: any) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.copy', (_: unknown, e: any) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })

  return { copied, toasts, opened, json: (name: string) => JSON.parse(files[`${DIR}/${name}.json`]!) }
}

const open = async ($: any) => {
  await $.command.run({ command: 'profiles', args: '' })

  return $.ui.mount(PANE)
}

test('a toggle rewrites the list and keeps the other keys', async ($, on) => {
  const w = world(on)
  const ui = await open($)
  expect(await ui.find({ key: 'plugins-off@m' })).toBeUndefined()
  await ui.press({ key: 'more-plugins' })
  await ui.press({ key: 'plugins-off@m' })
  expect(w.json('minimal')).toEqual({ description: 'Daily', plugins: ['a@m', 'off@m'], settings: { x: 1 } })
  await ui.press({ key: 'plugins-a@m' })
  expect(w.json('minimal').plugins).toEqual(['off@m'])
  expect(await ui.find({ key: 'plugins-a@m' })).toBeDefined()
  expect(w.toasts.length).toBe(2)
  await ui.unmount()
})

test('choosing on an open profile starts from the enabled plugins', async ($, on) => {
  const w = world(on)
  const ui = await open($)
  await ui.press({ key: 'profile-open' })
  await ui.press({ key: 'choose-plugins' })
  expect(w.json('open')).toEqual({ plugins: ['a@m'] })
  await ui.unmount()
})

test('the switch command is copied for another profile only', async ($, on) => {
  const w = world(on)
  const ui = await open($)
  expect(await ui.find({ key: 'switch' })).toBeUndefined()
  await ui.press({ key: 'profile-open' })
  await ui.press({ key: 'switch' })
  expect(w.copied).toEqual(['ccm open -r sid'])
  await ui.unmount()
})

test('a new profile copies the selected one and never overwrites', async ($, on) => {
  const w = world(on)
  const ui = await open($)
  await ui.input({ key: 'new-2', text: 'open' })
  expect(w.json('open')).toEqual({})
  await ui.input({ key: 'new-2', text: '../evil' })
  expect(await ui.find({ type: 'Text', text: /lowercase letters/ })).toBeDefined()
  await ui.input({ key: 'new-2', text: 'design' })
  expect(w.json('design')).toEqual(w.json('minimal'))
  await ui.unmount()
})

test('a profile with broken JSON shows the error and no controls', async ($, on) => {
  world(on, { [`${DIR}/minimal.json`]: '{' })
  const ui = await open($)
  expect(await ui.find({ type: 'Text', text: /Cannot read it/ })).toBeDefined()
  expect(await ui.find({ key: 'choose-plugins' })).toBeUndefined()
  await ui.unmount()
})

test('it opens over the whole window and draws there', async ($, on) => {
  const w = world(on)
  await $.command.run({ command: 'profiles', args: '' } as never)
  expect(w.opened[0]).toMatchObject({ placement: 'full', closeOnEscape: true })

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 180, placement: 'full' } })
  expect(await ui.find({ key: 'plugins-a@m' })).toBeDefined()
  await ui.unmount()
})

const ask = (on: any, reply: (options: string[]) => string) => {
  const offered: string[][] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_: unknown, e: any) => {
    const [q] = e.questions
    const labels = q.options.map((o: any) => o.label)
    offered.push(labels)

    return { result: { questions: e.questions, answers: { [q.question]: reply(labels) } } }
  })

  return offered
}

const runSwitch = ($: any) => $.command.run({ command: 'profiles', args: 'switch' })

test('switch asks and copies the command of the profile picked', async ($, on) => {
  const w = world(on)
  const offered = ask(on, labels => labels.find(l => l.startsWith('open'))!)
  await runSwitch($)
  expect(offered[0]).toEqual(['minimal (current): Daily', 'open'])
  expect(w.copied).toEqual(['ccm open -r sid'])
  expect(w.opened).toEqual([])
})

test('switch to the current profile copies nothing', async ($, on) => {
  const w = world(on)
  ask(on, labels => labels[0]!)
  await runSwitch($)
  expect(w.copied).toEqual([])
})

test('switch opens the pane when the dialog cannot hold every profile', async ($, on) => {
  const more = Object.fromEntries(['p1', 'p2', 'p3', 'p4'].map(n => [`${DIR}/${n}.json`, '{}']))
  const w = world(on, more)
  await runSwitch($)
  expect(w.opened.length).toBe(1)
})

test('what is on comes first, what is off is grouped by source', async ($, on) => {
  world(on, {
    '/h/.claude/settings.json': JSON.stringify({
      enabledPlugins: { 'z@m': false, 'b@other': false, 'c@m': false, 'k@other': true, 'a@m': true },
    }),
    [`${DIR}/minimal.json`]: JSON.stringify({ plugins: ['k@other', 'a@m'] }),
  })
  const ui = await open($)
  const rows = async () =>
    (await ui.findAll({ type: 'Button' })).map((b: any) => b.key).filter((k: string) => k.startsWith('plugins-'))
  expect(await rows()).toEqual(['plugins-a@m', 'plugins-k@other'])

  await ui.press({ key: 'more-plugins' })
  const laid = ['plugins-a@m', 'plugins-k@other', 'plugins-c@m', 'plugins-z@m', 'plugins-b@other']
  expect(await rows()).toEqual(laid)

  await ui.press({ key: 'plugins-a@m' })
  await ui.press({ key: 'plugins-b@other' })
  expect(await rows()).toEqual(laid)

  await ui.press({ key: 'more-plugins' })
  expect(await rows()).toEqual(['plugins-b@other', 'plugins-k@other'])
  await ui.unmount()
})
