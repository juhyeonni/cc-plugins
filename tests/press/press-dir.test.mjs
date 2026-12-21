import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../plugins/press/scripts/press-dir.mjs', import.meta.url))
const base = realpathSync(mkdtempSync(join(tmpdir(), 'press-dir-')))
const config = join(base, 'config')
const folder = (path) => {
  mkdirSync(join(base, path), { recursive: true })
  return join(base, path)
}
const dirOf = (cwd) => execFileSync(process.execPath, [script], { cwd, env: { ...process.env, CLAUDE_CONFIG_DIR: config }, encoding: 'utf8' }).trim()

test('each project has its own press folder under the config directory, outside the repo', () => {
  const repo = folder('app')
  execFileSync('git', ['init', '-q'], { cwd: repo })
  const inside = folder('app/src')

  assert.ok(dirOf(repo).startsWith(join(config, 'press')))
  assert.equal(dirOf(inside), dirOf(repo))
  assert.notEqual(dirOf(folder('other')), dirOf(repo))
  assert.equal(existsSync(config), false)
})
