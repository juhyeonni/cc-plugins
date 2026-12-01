import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const marker = (nonce) => `<!-- cc-result:${nonce} -->`

// newest comment whose first line is the nonce's marker and whose author is login
export function pickResult(comments, nonce, login) {
  const want = marker(nonce)
  const author = login.toLowerCase()
  const hits = comments.filter(
    (c) => (c.user?.login ?? '').toLowerCase() === author && (c.body ?? '').split('\n')[0].trim() === want,
  )
  return hits.at(-1)?.body ?? null
}

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

function main([number, nonce, repo]) {
  if (!/^\d+$/.test(number ?? '') || !/^[A-Za-z0-9]+$/.test(nonce ?? '')) {
    console.error('usage: result.mjs <issue-or-pr-number> <nonce> [owner/repo]')
    process.exit(2)
  }
  const login = gh(['api', 'user', '--jq', '.login']).trim()
  const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${repo ?? '{owner}/{repo}'}/issues/${number}/comments`]))
  const body = pickResult(pages.flat(), nonce, login)
  if (body === null) {
    console.error(`no comment by ${login} on #${number} starts with ${marker(nonce)}`)
    process.exit(1)
  }
  process.stdout.write(body)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
