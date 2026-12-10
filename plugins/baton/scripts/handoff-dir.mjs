import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const common = git('rev-parse', '--path-format=absolute', '--git-common-dir')
const root = basename(common) === '.git' ? dirname(common) : common || process.cwd()
const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const dir = join(config, 'handoffs', root.replace(/[^\p{L}\p{M}\p{N}]/gu, '-'))

if (!process.argv.includes('--list')) {
  console.log(dir)
  process.exit(0)
}

const current = git('branch', '--show-current')
const read = (file) => {
  const text = readFileSync(file, 'utf8')
  const branch = text.match(/^- .*?\bBranch: (\S+)/m)?.[1] ?? ''
  return { file, title: text.split('\n', 1)[0], branch, time: statSync(file).mtimeMs }
}
const here = ({ branch }) => current !== '' && branch === current
let files = []
try {
  files = readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => read(join(dir, name)))
    .sort((a, b) => here(b) - here(a) || b.time - a.time)
} catch {}
for (const { file, title, branch } of files) console.log(`${file}\t${title}\t${branch}`)
