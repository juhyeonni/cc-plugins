import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'

const git = () => {
  try {
    return execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return '/_nogit/x'
  }
}

const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const dir = join(config, 'handoffs', basename(dirname(git())))

if (!process.argv.includes('--list')) {
  console.log(dir)
  process.exit(0)
}

const title = (file) => readFileSync(file, 'utf8').split('\n', 1)[0]
let files = []
try {
  files = readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => join(dir, name))
    .map((file) => ({ file, time: statSync(file).mtimeMs }))
    .sort((a, b) => b.time - a.time)
} catch {}
for (const { file } of files) console.log(`${file}\t${title(file)}`)
