import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildArgs, chooseProfile } from '../../plugins/profile/scripts/ccm-args.mjs'

const SCRIPT = fileURLToPath(new URL('../../plugins/profile/scripts/ccm-args.mjs', import.meta.url))
const NAMES = ['minimal', 'research']
const after = (args, flag) => args[args.indexOf(flag) + 1]

test('a profile name is taken off the arguments', () => {
  assert.deepEqual(chooseProfile(['research', '-c'], NAMES, true), { name: 'research', rest: ['-c'] })
})

test('without a name the arguments go to the default profile', () => {
  assert.deepEqual(chooseProfile(['-p', 'research'], NAMES, true), { name: 'minimal', rest: ['-p', 'research'] })
})

test('no arguments asks only at a terminal with a choice to make', () => {
  assert.equal(chooseProfile([], NAMES, true).name, null)
  assert.equal(chooseProfile([], NAMES, false).name, 'minimal')
  assert.equal(chooseProfile([], ['minimal'], true).name, 'minimal')
})

test('plugins outside the profile are turned off and unknown ones warn', () => {
  const { args, warnings } = buildArgs('t', { plugins: ['a@m', 'typo@m'] }, { enabledPlugins: { 'a@m': false, 'b@m': true } })
  assert.deepEqual(JSON.parse(after(args, '--settings')).enabledPlugins, { 'a@m': true, 'b@m': false })
  assert.deepEqual(warnings, ['plugin not in settings.json: typo@m'])
})

test('only the listed MCP servers are kept, deferred', () => {
  const { args, warnings } = buildArgs(
    't',
    { mcp: ['x', 'gone'], mcpServers: { z: { url: 'z' } } },
    { mcpServers: { x: { url: 'x', alwaysLoad: true }, y: { url: 'y' } } },
  )
  assert.deepEqual(JSON.parse(after(args, '--mcp-config')).mcpServers, {
    x: { url: 'x', alwaysLoad: false },
    z: { url: 'z' },
  })
  assert.ok(args.includes('--strict-mcp-config'))
  assert.deepEqual(warnings, ['MCP server not configured: gone'])
})

test('an empty profile restricts nothing and only names itself', () => {
  assert.deepEqual(buildArgs('full', {}, { enabledPlugins: { 'a@m': true } }).args, [
    '--settings',
    '{"env":{"CCM_PROFILE":"full"}}',
  ])
})

test('the script prints NUL-separated arguments and keeps a multi-line prompt whole', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'ccm-'))
  t.after(() => rmSync(home, { recursive: true }))
  mkdirSync(join(home, '.claude', 'profiles'), { recursive: true })
  writeFileSync(join(home, '.claude', 'settings.json'), '{}')
  writeFileSync(join(home, '.claude.json'), '{}')
  writeFileSync(join(home, '.claude', 'profiles', 'research.json'), '{"tools":["Read","Bash"]}')
  const env = { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: '' }

  const ok = spawnSync(process.execPath, [SCRIPT, 'research', 'one\ntwo'], { env, encoding: 'utf8' })
  assert.deepEqual(ok.stdout.split('\0'), ['--tools', 'Read,Bash', '--settings', '{"env":{"CCM_PROFILE":"research"}}', 'one\ntwo'])

  const missing = spawnSync(process.execPath, [SCRIPT, '-c'], { env, encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /minimal\.json/)
})
