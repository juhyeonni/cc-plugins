import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface } from 'claude-code'

import type { Board, Profile } from '../types'

type Json = Record<string, unknown>
type ListKey = 'plugins' | 'mcp'

const PANE = 'profiles'
const NAME = /^[a-z0-9][a-z0-9_-]*$/
const EMPTY: Board = { current: '', selected: '', profiles: [], plugins: [], enabled: [], servers: [], notice: '' }

const board = atom({ plugin: 'profile', key: 'board' } as const, EMPTY, { shape: 'board-1' })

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
    await load($, isSet ? `Saved ${name}. It applies from the next start.` : `${name} changed on disk. Try again.`)
  } catch (error) {
    await load($, `Not saved: ${message(error)}`)
  }
}

const toggle = ($: EngineInterface, name: string, key: ListKey, id: string) =>
  edit($, name, json => {
    const list = strings(json[key]) ?? []

    return { ...json, [key]: list.includes(id) ? list.filter(x => x !== id) : [...list, id] }
  })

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
    await load($, from ? `Created ${name} from ${from}.` : `Created ${name}.`, name)
  } catch (error) {
    await load($, `Not created: ${message(error)}`)
  }
}

const copySwitch = async ($: EngineInterface, name: string, surface: RenderSurface) => {
  const command = `ccm ${name} -r ${await $.session.id()}`
  const { isCopied } = await $.ui.copy({ text: command, surface })
  const notice = `${isCopied ? 'Copied' : 'Could not copy'}: ${command}\nRun it after /exit, in the same directory.`
  await update($, board, b => ({ ...b, notice }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'profiles',
      description: 'See, edit and switch ccm profiles in a pane',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'profiles' }, async $ => {
    await load($)
    const { isPlaced } = await $.ui.open({ id: PANE, title: 'Profiles', focus: true })

    return { text: isPlaced ? 'Profiles pane opened.' : 'Profiles pane could not be placed.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const b = await read($, board)
    const profile = b.profiles.find(p => p.name === b.selected)

    const section = (p: Profile, key: ListKey, title: string, known: string[], start: string[]) => {
      const kept = p[key]
      const isStrict = key === 'mcp' && p.ownServers.length > 0
      const ids = [...(kept ?? []), ...known.filter(id => !kept?.includes(id))]

      return (
        <Box key={`section-${key}`} flexDirection="column" marginTop={1}>
          <Box flexDirection="row" columnGap={2}>
            <Text bold>{title}</Text>
            {!kept && (
              <Button key={`choose-${key}`} plain onPress={() => void startList($, p.name, key, isStrict ? [] : start)}>
                choose
              </Button>
            )}
          </Box>
          {!kept && <Text dimColor>{isStrict ? "Only this profile's own servers" : 'Not limited'}</Text>}
          {kept &&
            ids.map(id => (
              <Button
                key={`${key}-${id}`}
                plain
                dimColor={!kept.includes(id)}
                onPress={() => void toggle($, p.name, key, id)}
              >
                {`${kept.includes(id) ? '[x]' : '[ ]'} ${id}${known.includes(id) ? '' : ' (not configured)'}`}
              </Button>
            ))}
          {key === 'mcp' && isStrict && <Text dimColor>Own: {p.ownServers.join(', ')}</Text>}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
          {b.profiles.map(p => (
            <Button
              key={`profile-${p.name}`}
              plain
              dimColor={p.name !== b.selected}
              onPress={() => void load($, '', p.name)}
            >
              {`${p.name === b.selected ? '› ' : ''}${p.name}${p.name === b.current ? ' (current)' : ''}`}
            </Button>
          ))}
        </Box>
        {!b.current && <Text dimColor>This session was started without ccm.</Text>}
        {b.notice !== '' && <Text color="claude">{b.notice}</Text>}
        <Box flexDirection="column" overflowY="scroll">
          {!profile && <Text dimColor>No profiles yet. Name one below.</Text>}
          {profile?.error && <Text color="error">Cannot read it: {profile.error}</Text>}
          {profile && !profile.error && (
            <Box flexDirection="column">
              {profile.description !== '' && <Text>{profile.description}</Text>}
              {profile.name !== b.current && (
                <Button key="switch" variant="primary" onPress={press => void copySwitch($, profile.name, press.surface)}>
                  Copy switch command
                </Button>
              )}
              {section(profile, 'plugins', 'Plugins', b.plugins, b.enabled)}
              {section(profile, 'mcp', 'MCP servers', b.servers, b.servers)}
              <Box flexDirection="column" marginTop={1}>
                <Text bold>Tools</Text>
                <Text dimColor>{profile.tools ? profile.tools.join(', ') : 'Not limited'}</Text>
              </Box>
            </Box>
          )}
        </Box>
        {!profile?.error && (
          <Input
            key={`new-${b.profiles.length}`}
            label={profile ? `New from ${profile.name}: ` : 'New: '}
            placeholder="name"
            submitLabel="create"
            onSubmit={value => void create($, profile?.name ?? '', value)}
          />
        )}
      </Box>
    )
  })
}
