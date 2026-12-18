import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/macro-loop/scripts/records.mjs')

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const folder = () => realpathSync(mkdtempSync(join(tmpdir(), 'records-')))
const run = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })
const ok = (cwd, ...args) => {
  const r = run(cwd, ...args)
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}
const fails = (cwd, args, message) => {
  const r = run(cwd, ...args)
  assert.notEqual(r.status, 0)
  assert.equal(r.stdout, '')
  assert.match(r.stderr, message)
}
function repo({ config } = {}) {
  const root = folder()
  git(root, 'init', '-q', '-b', 'main')
  if (config) {
    mkdirSync(join(root, '.github'))
    writeFileSync(join(root, '.github/macro-loop.json'), '{}')
    git(root, 'add', '.')
  }
  git(root, 'commit', '-q', '--allow-empty', '-m', 'first')
  return root
}
function clone(source) {
  const root = join(folder(), 'clone')
  git(dirname(root), 'clone', '-q', source, root)
  return root
}

test('with no choice the mode is null and nothing is written', () => {
  const root = repo()
  assert.deepEqual(ok(root), { mode: null, source: null, dir: join(root, '.macro-loop') })
  assert.equal(existsSync(join(root, '.macro-loop')), false)
})

test('--set local leaves git status empty and is read back', () => {
  const root = repo()
  assert.equal(ok(root, '--set', 'local').mode, 'local')
  assert.equal(ok(root).source, 'yours')
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test("the repo's file on the default branch means github, and the person's choice wins over it", () => {
  const root = clone(repo({ config: true }))
  assert.deepEqual([ok(root).mode, ok(root).source], ['github', 'repo'])
  assert.deepEqual([ok(root, '--set', 'local').mode, ok(root).source], ['local', 'yours'])
})

// A `gh` first on PATH that answers `[fork, push]`, or fails.
const endWith = (root, answer) => {
  const bin = folder()
  writeFileSync(join(bin, 'gh'), answer ? `#!/bin/sh\necho '${answer}'\n` : '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const r = spawnSync(process.execPath, [SCRIPT, '--use', 'local'], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout).end
}

test('the draft PR is part of the approval in a repo set up for macro-loop, and asked for in another', () => {
  assert.equal(endWith(clone(repo({ config: true })), '[false,true]'), 'pr')
  assert.equal(endWith(clone(repo()), '[false,true]'), 'ask')
})

test('a fork, no push access or an unknown answer shows the text only, set up or not', () => {
  const root = clone(repo({ config: true }))
  for (const answer of ['[true,true]', '[false,false]', null]) assert.equal(endWith(root, answer), 'body')
})

test('without a remote the run ends with commits, and only --use local says how it ends', () => {
  const root = repo()
  assert.equal(endWith(root, '[false,true]'), 'commits')
  assert.equal('end' in ok(root), false)
})

test('a config file only in the working tree does not count', () => {
  const root = clone(repo())
  mkdirSync(join(root, '.github'))
  writeFileSync(join(root, '.github/macro-loop.json'), '{}')
  assert.equal(ok(root).mode, null)
})

test("with an upstream remote the repo's file is another project's: ask", () => {
  const root = clone(repo({ config: true }))
  git(root, 'remote', 'add', 'upstream', 'https://example.com/a/b.git')
  assert.equal(ok(root).mode, null)
})

test('--use local makes the folder, names the mode of this run and saves nothing', () => {
  const root = repo()
  assert.deepEqual([ok(root, '--use', 'local').mode, ok(root).mode], ['local', null])
  assert.equal(readFileSync(join(root, '.macro-loop/.gitignore'), 'utf8'), '*\n')
})

test('--use github wins over a saved local choice for this run only, and makes no folder', () => {
  const root = repo()
  assert.equal(ok(root, '--use', 'github').source, 'run')
  assert.equal(existsSync(join(root, '.macro-loop')), false)
  ok(root, '--set', 'local')
  assert.deepEqual([ok(root, '--use', 'github').mode, ok(root).mode], ['github', 'local'])
})

test('a linked worktree and a subfolder use the main checkout', () => {
  const root = repo()
  const tree = join(folder(), 'tree')
  git(root, 'worktree', 'add', '-q', tree)
  mkdirSync(join(root, 'a'))
  assert.equal(ok(tree, '--set', 'local').dir, join(root, '.macro-loop'))
  assert.equal(ok(join(root, 'a')).mode, 'local')
})

test('outside git the folder is made where the person is', () => {
  const root = folder()
  assert.deepEqual(ok(root, '--set', 'local'), { mode: 'local', source: 'yours', dir: join(root, '.macro-loop') })
})

test('a folder git would commit is refused, and its .gitignore is kept', () => {
  const root = repo()
  mkdirSync(join(root, '.macro-loop'))
  writeFileSync(join(root, '.macro-loop/.gitignore'), '*.log\n')
  fails(root, ['--set', 'local'], /does not ignore/)
  assert.equal(readFileSync(join(root, '.macro-loop/.gitignore'), 'utf8'), '*.log\n')
})

test('tracked records are refused', () => {
  const root = repo()
  mkdirSync(join(root, '.macro-loop'))
  writeFileSync(join(root, '.macro-loop/old.md'), 'x')
  git(root, 'add', '.')
  fails(root, ['--use', 'local'], /already tracks/)
})

test('an unknown mode and an unreadable config print nothing', () => {
  const root = repo()
  fails(root, ['--set', 'remote'], /local or github/)
  ok(root, '--set', 'local')
  writeFileSync(join(root, '.macro-loop/config.json'), '{')
  fails(root, [], /records:/)
})

test('#409 AC7: --use says whether the mode differs from the saved choice, and saves nothing', () => {
  const root = repo()
  ok(root, '--set', 'local')
  const config = () => readFileSync(join(root, '.macro-loop/config.json'), 'utf8')
  const before = config()
  assert.equal(ok(root, '--use', 'local').differs, false)
  assert.equal(ok(root, '--use', 'github').differs, true)
  assert.equal(config(), before)
  assert.equal('differs' in ok(root), false)
  assert.equal(ok(clone(repo({ config: true })), '--use', 'github').differs, false)
  // Nobody chose: the mode is this run's alone.
  assert.equal(ok(repo(), '--use', 'local').differs, true)
})
