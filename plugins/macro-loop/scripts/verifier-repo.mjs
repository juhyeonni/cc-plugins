#!/usr/bin/env node
// The plugin's PreToolUse hook on the Agent and Workflow tools (#251), from hooks/hooks.json.
// Claude Code makes a subagent's worktree from the repo the session was started in, so a verifier
// asked to judge another repo's change would fetch, diff and read the spec against the wrong one.
// A verifier or the security reviewer starts only when its `Head` is a commit in the session's
// repo. A workflow's agents do not pass through the Agent tool, so `execute`'s run is checked as a
// whole: each Issue's spec comment (else its PR head, else its branch) has to be that repo's.
// Anything else passes through unchanged. A lookup that fails refuses the start.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { REVIEWERS } from './identifier-lines.mjs'

const WORKFLOW = 'macro-loop:execute-run'

const input = JSON.parse(readFileSync(0, 'utf8'))
const call = input.tool_input ?? {}
const session = process.env.CLAUDE_PROJECT_DIR || input.cwd

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: session, encoding: 'utf8' })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`)
  return r.stdout.trim()
}

function succeeds(cmd, args) {
  try {
    run(cmd, args)
    return true
  } catch {
    return false
  }
}

const hasCommit = (rev) => succeeds('git', ['cat-file', '-e', `${rev}^{commit}`])

function agentProblem() {
  const head = /^Head: ([0-9a-f]{7,40})\s*$/m.exec(String(call.prompt ?? ''))?.[1]
  if (head && !hasCommit(head)) return `commit ${head} is not in it`
  return null
}

function issueProblem({ number, spec, pr, branch }) {
  if (spec) {
    const url = run('gh', ['api', `repos/{owner}/{repo}/issues/comments/${spec}`, '--jq', '.issue_url'])
    return url.endsWith(`/issues/${number}`) ? null : `spec comment ${spec} is not on its Issue #${number}`
  }
  if (pr) {
    const head = run('gh', ['api', `repos/{owner}/{repo}/pulls/${pr.number}`, '--jq', '.head.sha'])
    return head === pr.head ? null : `PR #${pr.number} there has another head`
  }
  return branch && !hasCommit(`refs/heads/${branch}`) ? `branch ${branch} is not in it` : null
}

function workflowProblem() {
  const args = typeof call.args === 'string' ? JSON.parse(call.args) : call.args
  for (const issue of args?.issues ?? []) {
    const problem = issueProblem(issue)
    if (problem) return problem
  }
  return null
}

function problem() {
  if (input.tool_name === 'Workflow') return call.name === WORKFLOW ? workflowProblem() : null
  return REVIEWERS.includes(call.subagent_type) ? agentProblem() : null
}

let reason
try {
  const found = problem()
  if (found) reason = `macro-loop: the verifiers' worktrees come from the repo this session was started in (${session}), and ${found}. Nothing was started. Start Claude Code in that repo's checkout and run it there.`
} catch (e) {
  reason = `macro-loop could not check that this change belongs to the repo this session was started in (${session}), so nothing was started: ${e.message}`
}
if (reason) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
