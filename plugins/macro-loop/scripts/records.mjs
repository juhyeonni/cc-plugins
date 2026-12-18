#!/usr/bin/env node
// Says where this repo's macro-loop records live, and sets it up. `init` and `goal` both use it,
// so what a person is shown and where a record is written cannot differ.
//
//   node records.mjs                        prints {"mode": "local"|"github"|null, "source": ..., "dir": ...}
//   node records.mjs --use local|github     for one run: "source" is "run", nothing is saved
//   node records.mjs --set local|github     saves the person's choice
//
// `--use local` and `--set` make .macro-loop/ and check that git ignores it. The mod shows the mode
// this prints (hooks/mode.mjs), so every run calls it with the mode it uses.
//
// The person's own choice, .macro-loop/config.json, wins over the repo's: .github/macro-loop.json on
// the default branch (ADR-0010), as last fetched. `null` means nobody chose: ask, never guess. It is
// also the answer when an `upstream` remote exists, since the repo's file is then another project's.
// `dir` is in the main checkout even from a linked worktree, whose removal would delete the records.
// Any failure prints nothing on stdout and exits non-zero.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

const MODES = ['local', 'github']

const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' })
const line = (r) => (r.status === 0 ? r.stdout.trim() : null)

function rootOf(cwd) {
  const common = line(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd))
  if (common === null) return { root: cwd, isGit: false }
  if (basename(common) === '.git') return { root: dirname(common), isGit: true }
  return { root: line(git(['rev-parse', '--show-toplevel'], cwd)) ?? cwd, isGit: true }
}

function ownMode(file) {
  if (!existsSync(file)) return null
  const { records } = JSON.parse(readFileSync(file, 'utf8'))
  if (!MODES.includes(records)) throw new Error(`\`records\` in ${file} must be local or github`)
  return records
}

function repoUsesGithub(root) {
  if (line(git(['remote', 'get-url', 'upstream'], root)) !== null) return false
  const head = line(git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], root))
  const branch = head ?? ['origin/main', 'origin/master'].find((b) => git(['rev-parse', '--verify', '-q', b], root).status === 0)
  return Boolean(branch) && git(['cat-file', '-e', `${branch}:.github/macro-loop.json`], root).status === 0
}

function assertIgnored(dir, root) {
  if (line(git(['ls-files', '--', dir], root))) throw new Error(`${dir} has files git already tracks: untrack them first`)
  for (const name of ['.gitignore', 'config.json', 'record.md']) {
    if (git(['check-ignore', '-q', join(dir, name)], root).status !== 0) throw new Error(`git does not ignore ${join(dir, name)}`)
  }
}

function prepare(dir, root, isGit) {
  mkdirSync(dir, { recursive: true })
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n')
  if (isGit) assertIgnored(dir, root)
}

function save(dir, mode) {
  const file = join(dir, 'config.json')
  const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  writeFileSync(file, `${JSON.stringify({ ...config, records: mode }, null, 2)}\n`)
}

try {
  const { values } = parseArgs({ options: { set: { type: 'string' }, use: { type: 'string' } } })
  for (const flag of ['set', 'use']) {
    if (values[flag] !== undefined && !MODES.includes(values[flag])) throw new Error(`--${flag} takes local or github`)
  }
  const { root, isGit } = rootOf(process.cwd())
  const dir = join(root, '.macro-loop')
  if (values.set || values.use === 'local') prepare(dir, root, isGit)
  if (values.set) save(dir, values.set)
  const own = ownMode(join(dir, 'config.json'))
  const repo = own === null && isGit && repoUsesGithub(root)
  const saved = { mode: own ?? (repo ? 'github' : null), source: own ? 'yours' : repo ? 'repo' : null, dir }
  console.log(JSON.stringify(values.use ? { mode: values.use, source: 'run', dir } : saved))
} catch (e) {
  console.error(`records: ${e.message}`)
  process.exit(1)
}
