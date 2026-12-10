import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../plugins/baton/scripts/handoff-dir.mjs', import.meta.url))
const base = realpathSync(mkdtempSync(join(tmpdir(), 'handoff-')))
const env = {
  ...process.env,
  CLAUDE_CONFIG_DIR: join(base, 'config'),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
}
const run = (cwd, command, args) => execFileSync(command, args, { cwd, env, encoding: 'utf8' }).trim()
const git = (cwd, ...args) => run(cwd, 'git', args)
const dirOf = (cwd) => run(cwd, process.execPath, [script])
const folder = (path) => {
  mkdirSync(join(base, path), { recursive: true })
  return join(base, path)
}
const repo = (path) => {
  const cwd = folder(path)
  git(cwd, 'init', '-q', '-b', 'main')
  git(cwd, 'commit', '-q', '--allow-empty', '-m', 'init')
  return cwd
}

test('a repo, its worktrees and its subfolders share one folder', () => {
  const main = repo('a/app')
  const linked = join(base, 'app-linked')
  git(main, 'worktree', 'add', '-q', '-b', 'side', linked)
  mkdirSync(join(main, 'src'))

  assert.equal(dirOf(linked), dirOf(main))
  assert.equal(dirOf(join(main, 'src')), dirOf(main))
})

test('same names, non-repo folders and submodules do not share', () => {
  const library = repo('library')
  const parent = repo('parent')
  git(parent, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'one')
  git(parent, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', library, 'two')
  const dirs = [
    repo('x/same'),
    repo('y/same'),
    folder('plain/one'),
    folder('plain/two'),
    folder('문서/가'),
    folder('문서/나'),
    parent,
    join(parent, 'one'),
    join(parent, 'two'),
  ].map(dirOf)

  assert.equal(new Set(dirs).size, dirs.length)
})

test("--list puts the current branch's handoffs first, then the rest, newest first", () => {
  const cwd = repo('listing')
  git(cwd, 'switch', '-q', '-c', 'feat/mine')
  const dir = dirOf(cwd)
  mkdirSync(dir, { recursive: true })
  const add = (name, branch, time) => {
    const file = join(dir, `${name}.md`)
    writeFileSync(file, `# Handoff: ${name}\n\n- Written: 2026-01-01 / Branch: ${branch} / Uncommitted changes: no\n`)
    utimesSync(file, time, time)
  }
  add('mine-old', 'feat/mine', 100)
  add('other-new', 'main', 400)
  add('mine-new', 'feat/mine', 200)
  add('other-old', 'main (original checkout)', 300)

  const rows = run(cwd, process.execPath, [script, '--list'])
    .split('\n')
    .map((line) => line.split('\t').slice(1))

  assert.deepEqual(rows, [
    ['# Handoff: mine-new', 'feat/mine'],
    ['# Handoff: mine-old', 'feat/mine'],
    ['# Handoff: other-new', 'main'],
    ['# Handoff: other-old', 'main'],
  ])
})

test('--list prints nothing when there is no handoff', () => {
  assert.equal(run(folder('empty'), process.execPath, [script, '--list']), '')
})
