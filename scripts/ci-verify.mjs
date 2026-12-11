// Runs macro-loop's verify from a GitHub Actions job (#346). It goes through the Agent SDK,
// which the Max plan's monthly API credit covers, and not `claude -p`, which it does not.
// The job's result is the PR's trusted verify comment for the head, read back through trust.mjs.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const PLUGIN = resolve(ROOT, 'plugins/macro-loop')

// A PR from a fork gets no secrets: nothing to run with, and nothing failed.
export const skipReason = (env) => env.ANTHROPIC_API_KEY
  ? null
  : 'Skipped: no ANTHROPIC_API_KEY, as on a PR from a fork, which gets no secrets. Verify it from a session with /macro-loop:verify.'

// The policy that replaces verify's question (#346 D4): a trusted author's PR runs both, any other neither.
export const runFlags = (authorTrusted) => (authorTrusted ? 'yes' : 'no')

export const prompt = (n, authorTrusted) => [
  `/macro-loop:verify PR #${n}, branch pr-${n}`,
  'CI: yes',
  `Run spec commands: ${runFlags(authorTrusted)}`,
  `Run tests and lint: ${runFlags(authorTrusted)}`,
].join('\n')

// A PR merged before or during the run has nothing left to judge: marking it ready and merging
// it at once starts this job as the merge lands, and the verify that follows posts no verdict.
export const mergedSkip = (n) => `Skipped: PR #${n} is already merged, so there is nothing to verify.`

// Two stops verify makes in CI, where nobody can answer, read from the PR before the run so it
// starts no agent: a PR without a `Closes #<n>` line has no Issue to judge against, and past
// the cap (three or more verdicts, the newest NEEDS-FIX) only a person may start another round.
export function stopReason(n, pr) {
  if (pr.closesAll.length === 0) return `Skipped: PR #${n} has no Closes #<n> line, so there is no Issue to verify it against. Add one and run verify again, or verify it from a session.`
  if (pr.round > 3 && pr.lastVerdictResult === 'NEEDS-FIX') return `Skipped: PR #${n} is past verify's round cap with a NEEDS-FIX, so a person decides what happens next. To run another round anyway, ask for it from a session with /macro-loop:verify.`
  return null
}

// PASS passes the check; NEEDS-FIX fails it (#346 D9). Only a verdict this run posted counts:
// `before` is the PR as it stood before the run, so an earlier verdict for the same head, such
// as a session's PASS, cannot pass a run that posted nothing, which is INCONCLUSIVE, unless the
// PR was merged meanwhile (`merged`).
export function outcome(before, after, merged = false) {
  const sha = after.lastVerdictSha
  const judged = after.round > before.round && sha && after.head && (after.head.startsWith(sha) || sha.startsWith(after.head))
  if (!judged && merged) return { code: 0, message: `Skipped: the PR was merged during this run, which posted no verdict for ${after.head}.` }
  if (!judged) return { code: 1, message: `INCONCLUSIVE: this run posted no verdict for ${after.head}. See the log above.` }
  if (after.lastVerdictResult === 'PASS') return { code: 0, message: `PASS (round ${after.round - 1})` }
  return { code: 1, message: `${after.lastVerdictResult ?? 'NEEDS-FIX'} (round ${after.round - 1}): see the verdict comment on the PR.` }
}

const isMerged = (n) => execFileSync('gh', ['api', `repos/{owner}/{repo}/pulls/${n}`, '--jq', '.merged'], { cwd: ROOT, encoding: 'utf8' }).trim() === 'true'

const trust = (n) => JSON.parse(execFileSync('node', [resolve(PLUGIN, 'scripts/trust.mjs'), '--pr', String(n)], { cwd: ROOT, encoding: 'utf8' })).pr

async function main() {
  const reason = skipReason(process.env)
  if (reason) {
    console.log(reason)
    return 0
  }
  const n = Number(process.env.PR_NUMBER)
  if (!Number.isInteger(n) || n < 1) throw new Error(`PR_NUMBER must be a PR number, got ${process.env.PR_NUMBER}`)
  if (isMerged(n)) {
    console.log(mergedSkip(n))
    return 0
  }
  const before = trust(n)
  const stop = stopReason(n, before)
  if (stop) {
    console.log(stop)
    return 0
  }
  execFileSync('git', ['fetch', 'origin', `+refs/pull/${n}/head:refs/heads/pr-${n}`], { cwd: ROOT, stdio: 'inherit' })
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const options = {
    cwd: ROOT,
    plugins: [{ type: 'local', path: PLUGIN }],
    // No permission prompts on a throwaway runner; the plugin's hooks still deny what they deny.
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    disallowedTools: ['AskUserQuestion'],
  }
  for await (const m of query({ prompt: prompt(n, before.authorTrusted), options })) {
    if (m.type === 'assistant') {
      for (const b of m.message?.content ?? []) if (b.type === 'tool_use') console.log(`tool: ${b.name}${b.input?.subagent_type ? ` ${b.input.subagent_type}` : ''}`)
    }
    // Which credential paid, and how much: the log is where a person checks the bill against.
    if (m.type === 'system' && m.subtype === 'init') console.log(`auth: ${m.apiKeySource}, model: ${m.model}`)
    if (m.type === 'result') console.log(`session: ${m.subtype}, cost: $${m.total_cost_usd?.toFixed(2)}\n${m.result ?? ''}`)
  }
  const { code, message } = outcome(before, trust(n), isMerged(n))
  console.log(message)
  return code
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code), (e) => {
    console.error(e.message)
    process.exit(1)
  })
}
