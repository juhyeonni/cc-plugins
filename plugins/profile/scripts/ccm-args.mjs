#!/usr/bin/env node
// Prints the arguments for `claude`, NUL-separated. The shell function runs claude itself,
// because `claude` may be a shell function too (account switching).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isatty } from 'node:tty'
import { fileURLToPath } from 'node:url'

export const DEFAULT_PROFILE = 'minimal'

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read ${path}: ${error.message}`)
  }
}

export function listProfiles(dir) {
  if (!existsSync(dir)) return []
  const names = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .sort()
  return names.includes(DEFAULT_PROFILE)
    ? [DEFAULT_PROFILE, ...names.filter((name) => name !== DEFAULT_PROFILE)]
    : names
}

// name is null when the person should pick one
export function chooseProfile(argv, names, isInteractive) {
  if (names.includes(argv[0])) return { name: argv[0], rest: argv.slice(1) }
  if (argv.length === 0 && isInteractive && names.length > 1) return { name: null, rest: [] }
  return { name: DEFAULT_PROFILE, rest: argv }
}

// A key the profile leaves out keeps Claude Code's own behaviour.
export function buildArgs(name, profile, { enabledPlugins = {}, mcpServers = {} }) {
  const args = []
  const warnings = []
  const settings = {
    ...profile.settings,
    env: { ...profile.settings?.env, CCM_PROFILE: name },
  }

  if (profile.plugins) {
    const keep = new Set(profile.plugins)
    settings.enabledPlugins = Object.fromEntries(
      Object.keys(enabledPlugins).map((id) => [id, keep.has(id)]),
    )
    for (const id of keep) {
      if (!(id in enabledPlugins)) warnings.push(`plugin not in settings.json: ${id}`)
    }
  }

  // --tools and --mcp-config take several values, so another flag must follow each
  if (profile.tools) args.push('--tools', profile.tools.join(','))

  if (profile.mcp || profile.mcpServers) {
    const servers = {}
    for (const server of profile.mcp ?? []) {
      if (mcpServers[server]) servers[server] = { ...mcpServers[server], alwaysLoad: false }
      else warnings.push(`MCP server not configured: ${server}`)
    }
    Object.assign(servers, profile.mcpServers)
    args.push('--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: servers }))
  }

  args.push('--settings', JSON.stringify(settings))
  return { args, warnings }
}

function pick(names, dir) {
  const lines = names.map((name) => {
    const { description = '' } = readJson(join(dir, `${name}.json`))
    return `${name}\t${description}`
  })
  const picked = spawnSync('fzf', ['--prompt=profile> ', '--height=40%', '--reverse', '--delimiter=\t'], {
    input: lines.join('\n'),
    stdio: ['pipe', 'pipe', 'inherit'],
    encoding: 'utf8',
  })
  if (picked.error) throw new Error(`fzf is needed to pick; or run: ccm <${names.join('|')}>`)
  return picked.status === 0 ? picked.stdout.split('\t')[0].trim() : null
}

function configDir(home) {
  if (process.env.CLAUDE_CONFIG_DIR) return process.env.CLAUDE_CONFIG_DIR
  const accounts = join(home, '.claude-accounts')
  const pointer = join(accounts, '.default')
  return existsSync(pointer) ? join(accounts, readFileSync(pointer, 'utf8').trim()) : home
}

function main() {
  const home = homedir()
  const dir = join(home, '.claude', 'profiles')
  const names = listProfiles(dir)
  const { name: chosen, rest } = chooseProfile(process.argv.slice(2), names, isatty(0))
  const name = chosen ?? pick(names, dir)
  if (!name) process.exit(130)

  const { args, warnings } = buildArgs(name, readJson(join(dir, `${name}.json`)), {
    ...readJson(join(home, '.claude', 'settings.json')),
    ...readJson(join(configDir(home), '.claude.json')),
  })
  for (const warning of warnings) console.error(`ccm: ${name}: ${warning}`)
  process.stdout.write([...args, ...rest].join('\0'))
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`ccm: ${error.message}`)
    process.exit(1)
  }
}
