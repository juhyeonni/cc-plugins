import { execFileSync } from 'node:child_process'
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
console.log(join(config, 'handoffs', basename(dirname(git()))))
