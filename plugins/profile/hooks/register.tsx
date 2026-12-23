import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface } from 'claude-code'

import type { Board, ListKey, Profile } from '../types'

type Json = Record<string, unknown>

const PANE = 'profiles'
const NAME = /^[a-z0-9][a-z0-9_-]*$/
const LIST_WIDTH = 28
const FULL_WIDTH = 124
const MAX_OPTIONS = 4
const EMPTY: Board = {
  current: '',
  selected: '',
  profiles: [],
  plugins: [],
  enabled: [],
  servers: [],
  notice: '',
  touched: {},
  expanded: [],
}

const board = atom({ plugin: 'profile', key: 'board' } as const, EMPTY, { shape: 'board-3' })

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : undefined

const parse = (text: string): Json => {
  const value: unknown = JSON.parse(text)
  if (!isObject(value)) throw new Error('not a JSON object')

  return value
}

const keysOf = (value: unknown) => (isObject(value) ? Object.keys(value) : [])

const homeDir = async ($: EngineInterface) => {
  const home = await $.env.get('HOME')
  if (!home) throw new Error('HOME is not set')

  return home
}

const pathOf = async ($: EngineInterface, name: string) => `${await homeDir($)}/.claude/profiles/${name}.json`

const readProfile = async ($: EngineInterface, name: string): Promise<Profile> => {
  try {
    const json = parse(await $.fs.read(await pathOf($, name)))

    return {
      name,
      description: typeof json.description === 'string' ? json.description : '',
      plugins: strings(json.plugins),
      mcp: strings(json.mcp),
      ownServers: keysOf(json.mcpServers),
      tools: strings(json.tools),
    }
  } catch (error) {
    return { name, error: message(error), description: '', ownServers: [] }
  }
}

const load = async ($: EngineInterface, notice = '', select?: string) => {
  const home = await homeDir($)
  const problems: string[] = []
  // These files can hold secrets, so only the key names leave this function.
  const names = async (path: string, key: string) => {
    try {
      const value = parse(await $.fs.read(path))[key]
      const all = keysOf(value)

      return { all, on: all.filter(id => isObject(value) && value[id] === true) }
    } catch (error) {
      problems.push(`Cannot read ${path}: ${message(error)}`)

      return { all: [], on: [] }
    }
  }

  const dir = `${home}/.claude/profiles`
  const files = (await $.fs.exists(dir)) ? await $.fs.list(dir) : []
  const profiles = await Promise.all(
    files
      .filter(f => f.name.endsWith('.json'))
      .map(f => f.name.slice(0, -'.json'.length))
      .sort()
      .map(name => readProfile($, name)),
  )
  const plugins = await names(`${home}/.claude/settings.json`, 'enabledPlugins')
  const configDir = (await $.env.get('CLAUDE_CONFIG_DIR')) || home
  const servers = await names(`${configDir}/.claude.json`, 'mcpServers')
  const current = (await $.env.get('CCM_PROFILE')) ?? ''

  await update($, board, b => {
    const has = (name: string) => profiles.some(p => p.name === name)
    const selected = [select ?? b.selected, current].find(has) ?? profiles[0]?.name ?? ''

    return {
      ...b,
      current,
      selected,
      profiles,
      plugins: plugins.all,
      enabled: plugins.on,
      servers: servers.all,
      notice: [notice, ...problems].filter(Boolean).join('\n'),
    }
  })
}

const edit = async ($: EngineInterface, name: string, change: (json: Json) => Json) => {
  try {
    const path = await pathOf($, name)
    const { version } = await $.fs.stat(path)
    if (version === undefined) throw new Error('the file has no version to check against')
    const next = change(parse(await $.fs.read(path)))
    const { isSet } = await $.fs.write(path, `${JSON.stringify(next, null, 2)}\n`, { ifVersion: version })
    await load($, isSet ? '' : `${name} changed on disk. Try again.`)
    if (isSet) $.ui.toast(`Saved ${name}. It applies from the next start.`)
  } catch (error) {
    await load($, `Not saved: ${message(error)}`)
  }
}

const rowOf = (key: ListKey, id: string) => `${key}-${id}`

const toggle = async ($: EngineInterface, name: string, key: ListKey, id: string) => {
  // A pressed row keeps its place, so the press can be undone.
  await update($, board, b => {
    const isOn = b.profiles.find(p => p.name === name)?.[key]?.includes(id) ?? false

    return { ...b, touched: { [rowOf(key, id)]: isOn, ...b.touched } }
  })
  await edit($, name, json => {
    const list = strings(json[key]) ?? []

    return { ...json, [key]: list.includes(id) ? list.filter(x => x !== id) : [...list, id] }
  })
}

const select = async ($: EngineInterface, name: string) => {
  await update($, board, b => ({ ...b, touched: {} }))
  await load($, '', name)
}

const nameOf = (id: string) => id.split('@')[0] ?? id

const sourceOf = (id: string) => id.split('@')[1] ?? ''

const byName = (a: string, b: string) => nameOf(a).localeCompare(nameOf(b))

const expand = ($: EngineInterface, key: ListKey) =>
  update($, board, b => ({
    ...b,
    touched: Object.fromEntries(Object.entries(b.touched).filter(([row]) => !row.startsWith(`${key}-`))),
    expanded: b.expanded.includes(key) ? b.expanded.filter(k => k !== key) : [...b.expanded, key],
  }))

const startList = ($: EngineInterface, name: string, key: ListKey, list: string[]) =>
  edit($, name, json => ({ ...json, [key]: list }))

const create = async ($: EngineInterface, from: string, text: string) => {
  const name = text.trim()
  if (!name) return
  if (!NAME.test(name)) return load($, 'A name is lowercase letters, digits, - and _.')

  try {
    const json = from ? parse(await $.fs.read(await pathOf($, from))) : {}
    const { isSet } = await $.fs.write(await pathOf($, name), `${JSON.stringify(json, null, 2)}\n`, { ifVersion: 0 })
    if (!isSet) return load($, `${name} already exists.`)
    await select($, name)
    $.ui.toast(from ? `Created ${name} from ${from}.` : `Created ${name}.`)
  } catch (error) {
    await load($, `Not created: ${message(error)}`)
  }
}

const copySwitch = async ($: EngineInterface, name: string, surface?: RenderSurface) => {
  const command = `ccm ${name} -r ${await $.session.id()}`
  const { isCopied } = await $.ui.copy({ text: command, surface })

  return `${isCopied ? 'Copied' : 'Could not copy'}: ${command}\nRun it after /exit, in the same directory.`
}

const openPane = async ($: EngineInterface) => {
  const { isPlaced } = await $.ui.open({
    id: PANE,
    title: 'Profiles',
    focus: true,
    closeOnEscape: true,
    placement: 'full',
  })

  return { text: isPlaced ? 'Profiles pane opened.' : 'Profiles pane could not be placed.' }
}

const labelOf = (p: Profile, current: string) => {
  const name = p.name === current ? `${p.name} (current)` : p.name

  return p.description ? `${name}: ${p.description}` : name
}

const askSwitch = async ($: EngineInterface) => {
  const { profiles, current } = await read($, board)
  const usable = profiles.filter(p => !p.error)
  const others = usable.filter(p => p.name !== current)
  if (others.length === 0) return { text: 'There is no other profile. Create one with /profiles.' }
  if (others.length > MAX_OPTIONS) return openPane($)

  // The dialog pads a single option with Yes and No, so the current profile joins it.
  const offered = others.length === 1 ? usable : others
  const options = offered.map(p => labelOf(p, current))
  const answer = await $.ui
    .ask('Which profile should this conversation continue under?', { header: 'Profile', options: options.length > 1 ? options : [...options, 'Stay here'] })
    .catch(() => undefined)
  if (answer === undefined) return { text: 'No profile picked.' }

  const picked = offered[options.indexOf(answer)] ?? usable.find(p => p.name === answer.trim())
  if (!picked || picked.name === current) return { text: 'Staying on this profile.' }

  return { text: await copySwitch($, picked.name) }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'profiles',
      description: 'See, edit and switch ccm profiles',
      argumentHint: '[switch]',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'profiles' }, async ($, e) => {
    await update($, board, b => ({ ...b, touched: {}, expanded: [] }))
    await load($)

    return e.args.trim() === 'switch' ? askSwitch($) : openPane($)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const b = await read($, board)
    const profile = b.profiles.find(p => p.name === b.selected)
    const isWide = e.props.bodyColumns >= 90
    const margin = e.props.placement === 'full' ? Math.max(0, Math.floor((e.props.bodyColumns - FULL_WIDTH) / 2)) : 0

    const section = (p: Profile, key: ListKey, title: string, known: string[], start: string[]) => {
      const kept = p[key]
      const isStrict = key === 'mcp' && p.ownServers.length > 0
      const isExpanded = b.expanded.includes(key)
      const ids = [...known, ...(kept ?? []).filter(id => !known.includes(id))]
      const isOnTop = (id: string) => b.touched[rowOf(key, id)] ?? kept?.includes(id) ?? false
      const onTop = ids.filter(isOnTop).sort(byName)
      const rest = ids.filter(id => !isOnTop(id)).sort(byName)
      const sources = [...new Set(rest.map(sourceOf))].sort()

      const row = (id: string, source: string) => (
        <Button
          key={rowOf(key, id)}
          plain
          dimColor={!kept?.includes(id)}
          onPress={() => void toggle($, p.name, key, id)}
        >
          {`${kept?.includes(id) ? '[x]' : '[ ]'} ${nameOf(id)}`}
          <Text dimColor>{`${source && ` @${source}`}${known.includes(id) ? '' : ' (not configured)'}`}</Text>
        </Button>
      )

      return (
        <Box key={`section-${key}`} flexDirection="column" flexShrink={0}>
          <Box flexDirection="row" columnGap={2}>
            <Text bold>{title}</Text>
            {kept && <Text dimColor>{`${kept.length}/${ids.length}`}</Text>}
            {!kept && (
              <Button key={`choose-${key}`} plain onPress={() => void startList($, p.name, key, isStrict ? [] : start)}>
                choose
              </Button>
            )}
          </Box>
          {!kept && <Text dimColor>{isStrict ? "Only this profile's own servers" : 'Not limited'}</Text>}
          {kept && onTop.map(id => row(id, sourceOf(id)))}
          {key === 'mcp' && isStrict && <Text dimColor>Own: {p.ownServers.join(', ')}</Text>}
          {kept && rest.length > 0 && (
            <Button key={`more-${key}`} plain dimColor onPress={() => void expand($, key)}>
              {isExpanded ? `hide ${rest.length} off` : `show ${rest.length} off`}
            </Button>
          )}
          {kept &&
            isExpanded &&
            sources.map(source => (
              <Box key={`off-${key}-${source}`} flexDirection="column" marginTop={1}>
                {source !== '' && <Text bold>{source}</Text>}
                {rest.filter(id => sourceOf(id) === source).map(id => row(id, ''))}
              </Box>
            ))}
        </Box>
      )
    }

    const list = (
      <Box flexDirection="column" width={isWide ? LIST_WIDTH : undefined} flexShrink={0}>
        <Text bold>Profiles</Text>
        {b.profiles.map(p => (
          <Button
            key={`profile-${p.name}`}
            plain
            autoFocus={p.name === b.selected ? true : undefined}
            dimColor={p.name !== b.selected}
            onPress={() => void select($, p.name)}
          >
            {`${p.name === b.selected ? '›' : ' '} ${p.name}${p.name === b.current ? ' (current)' : ''}`}
          </Button>
        ))}
        {!profile?.error && (
          <Box marginTop={1}>
            <Input
              key={`new-${b.profiles.length}`}
              label="+ new"
              placeholder="name"
              submitLabel="create"
              onSubmit={value => void create($, profile?.name ?? '', value)}
            />
          </Box>
        )}
      </Box>
    )

    const detail = (p: Profile) => (
      <Box flexDirection="column" flexGrow={1} flexShrink={1} rowGap={1}>
        <Box flexDirection="column">
          <Text bold color="claude">
            {p.name}
          </Text>
          {p.description !== '' && <Text>{p.description}</Text>}
        </Box>
        {p.name !== b.current && (
          <Button
            key="switch"
            variant="primary"
            onPress={press =>
              void copySwitch($, p.name, press.surface).then(notice => update($, board, now => ({ ...now, notice })))
            }
          >
            Copy switch command
          </Button>
        )}
        <Box flexDirection={isWide ? 'row' : 'column'} columnGap={4} rowGap={1}>
          {section(p, 'plugins', 'Plugins', b.plugins, b.enabled)}
          <Box flexDirection="column" rowGap={1} flexShrink={1}>
            {section(p, 'mcp', 'MCP servers', b.servers, b.servers)}
            <Box flexDirection="column">
              <Text bold>Tools</Text>
              <Text dimColor>{p.tools ? p.tools.join(', ') : 'Not limited'}</Text>
            </Box>
          </Box>
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" paddingX={margin}>
        {!b.current && <Text dimColor>This session was started without ccm.</Text>}
        {b.notice !== '' && <Text color="claude">{b.notice}</Text>}
        <Box flexDirection="column" overflowY="scroll">
          <Box flexDirection={isWide ? 'row' : 'column'} columnGap={3} rowGap={1}>
            {list}
            {!profile && <Text dimColor>No profiles yet. Name one to create it.</Text>}
            {profile?.error && <Text color="error">Cannot read it: {profile.error}</Text>}
            {profile && !profile.error && detail(profile)}
          </Box>
        </Box>
      </Box>
    )
  })
}
