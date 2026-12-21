import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const gitDir = () => {
  try {
    return execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const common = gitDir()
const root = basename(common) === '.git' ? dirname(common) : common || process.cwd()
const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
console.log(join(config, 'press', root.replace(/[^\p{L}\p{M}\p{N}]/gu, '-')))
