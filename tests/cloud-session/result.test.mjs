import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pickResult } from '../../plugins/cloud-session/skills/cloud-session/scripts/result.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = join(ROOT, 'plugins/cloud-session/skills/cloud-session/scripts/result.mjs')

const c = (login, body) => ({ user: { login }, body })

test('pickResult: returns the comment with the nonce marker on its first line by the login', () => {
  const comments = [c('me', 'hello'), c('me', '<!-- cc-result:abc123 -->\nthe result')]
  assert.equal(pickResult(comments, 'abc123', 'me'), '<!-- cc-result:abc123 -->\nthe result')
})

test('pickResult: login compares case-insensitively and the newest match wins', () => {
  const comments = [c('Me', '<!-- cc-result:abc -->\nold'), c('me', '<!-- cc-result:abc -->\nnew')]
  assert.equal(pickResult(comments, 'abc', 'ME'), '<!-- cc-result:abc -->\nnew')
})

test('pickResult: ignores another nonce, another author, and the marker below the first line', () => {
  const comments = [
    c('me', '<!-- cc-result:other -->\nwrong nonce'),
    c('someone', '<!-- cc-result:abc -->\nwrong author'),
    c('me', 'intro\n<!-- cc-result:abc -->\nmarker too low'),
  ]
  assert.equal(pickResult(comments, 'abc', 'me'), null)
})

// a fake gh on PATH: `gh api user` prints the login, any other call prints the comment pages
const run = (pages, args) => {
  const dir = mkdtempSync(join(tmpdir(), 'cloud-session-'))
  writeFileSync(join(dir, 'pages.json'), JSON.stringify(pages))
  const gh = join(dir, 'gh')
  writeFileSync(gh, `#!/bin/sh\nif [ "$2" = user ]; then echo me; else cat "${join(dir, 'pages.json')}"; fi\n`)
  chmodSync(gh, 0o755)
  const env = { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` }
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env })
}

test('cli: prints the matching body across pages', { skip: process.platform === 'win32' }, () => {
  const r = run([[c('me', 'x')], [c('me', '<!-- cc-result:n1 -->\nok')]], ['12', 'n1'])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, '<!-- cc-result:n1 -->\nok')
})

test('cli: no match exits non-zero, says so, and prints no result', { skip: process.platform === 'win32' }, () => {
  const r = run([[c('other', '<!-- cc-result:n1 -->\nforged')]], ['12', 'n1'])
  assert.equal(r.status, 1)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, /no comment by me on #12 starts with <!-- cc-result:n1 -->/)
})
