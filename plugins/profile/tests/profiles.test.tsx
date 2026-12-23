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
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.copy', (_: unknown, e: any) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })

  return { copied, json: (name: string) => JSON.parse(files[`${DIR}/${name}.json`]!) }
}

const open = async ($: any) => {
  await $.command.run({ command: 'profiles', args: '' })

  return $.ui.mount(PANE)
}

test('a toggle rewrites the list and keeps the other keys', async ($, on) => {
  const w = world(on)
  const ui = await open($)
  await ui.press({ key: 'plugins-off@m' })
  expect(w.json('minimal')).toEqual({ description: 'Daily', plugins: ['a@m', 'off@m'], settings: { x: 1 } })
  await ui.press({ key: 'plugins-a@m' })
  expect(w.json('minimal').plugins).toEqual(['off@m'])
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
