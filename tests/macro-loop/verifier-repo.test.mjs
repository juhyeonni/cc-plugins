import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const HOOK = join(ROOT, 'plugins/macro-loop/scripts/verifier-repo.mjs')
const { wrapper } = await import(pathToFileURL(join(ROOT, 'plugins/macro-loop/scripts/run-wrapper.mjs')).href)
const MISSING = 'f'.repeat(40)

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

// The session's repo, a linked worktree of it, and a `gh` that answers from a table.
const tmp = mkdtempSync(join(tmpdir(), 'repo-hook-'))
const repo = join(tmp, 'repo')
mkdirSync(repo)
git(repo, 'init', '-q', '-b', 'main')
git(repo, 'commit', '-q', '--allow-empty', '-m', 'one')
git(repo, 'worktree', 'add', '-q', '-b', 'side', join(tmp, 'linked'))
const HEAD = git(repo, 'rev-parse', 'HEAD')

mkdirSync(join(tmp, 'bin'))
writeFileSync(
  join(tmp, 'bin', 'gh'),
  `#!/usr/bin/env node
const r = JSON.parse(process.env.GH_STUB)[process.argv.slice(2).join(' ')]
if (r === undefined) { process.stderr.write('HTTP 404'); process.exit(1) }
process.stdout.write(r)
`,
)
chmodSync(join(tmp, 'bin', 'gh'), 0o755)

function hook(toolName, toolInput, { session = repo, responses = {} } = {}) {
  const env = { PATH: [join(tmp, 'bin'), process.env.PATH].join(delimiter), CLAUDE_PROJECT_DIR: session, GH_STUB: JSON.stringify(responses) }
  const input = { cwd: tmp, hook_event_name: 'PreToolUse', tool_name: toolName, tool_input: toolInput }
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null
}

const agent = (type, head) => hook('Agent', { subagent_type: type, prompt: `Axis: spec\nHead: ${head}` })
const workflow = (issue, responses, name = 'macro-loop:execute-run') => hook('Workflow', { name, args: { issues: [issue] } }, { responses })
const spec = 'api repos/{owner}/{repo}/issues/comments/9 --jq .issue_url'
const pull = 'api repos/{owner}/{repo}/pulls/3 --jq .head.sha'

test('a head the session repo lacks: the verifier and the security reviewer are refused', () => {
  for (const type of ['macro-loop:verifier', 'macro-loop:security-reviewer']) {
    const out = agent(type, MISSING)
    assert.equal(out.permissionDecision, 'deny')
    assert.match(out.permissionDecisionReason, /that repo's checkout/)
    assert.ok(out.permissionDecisionReason.includes(repo))
  }
})

test('a head the session repo has, from a linked worktree too, or another agent: unchanged', () => {
  assert.equal(agent('macro-loop:verifier', HEAD), null)
  assert.equal(hook('Agent', { subagent_type: 'macro-loop:verifier', prompt: `Head: ${HEAD}` }, { session: join(tmp, 'linked') }), null)
  assert.equal(agent('Explore', MISSING), null)
})

test('execute: a spec comment of this repo passes, one of another is refused', () => {
  const issue = { number: 1, spec: 9 }
  assert.equal(workflow(issue, { [spec]: 'https://api.github.com/repos/o/r/issues/1' }), null)
  assert.equal(workflow(issue, { [spec]: 'https://api.github.com/repos/o/r/issues/12' }).permissionDecision, 'deny')
  assert.equal(workflow(issue, {}).permissionDecision, 'deny')
})

test('execute without a spec: the PR head, else the branch, has to be this repo\'s', () => {
  const pr = { number: 1, spec: null, pr: { number: 3, head: HEAD } }
  assert.equal(workflow(pr, { [pull]: HEAD }), null)
  assert.equal(workflow(pr, { [pull]: MISSING }).permissionDecision, 'deny')
  assert.equal(workflow({ number: 1, branch: 'side' }), null)
  assert.equal(workflow({ number: 1, branch: '1-elsewhere' }).permissionDecision, 'deny')
})

test('another workflow: unchanged', () => {
  assert.equal(workflow({ number: 1, spec: 9 }, {}, 'something-else'), null)
})

const HERE = { [spec]: 'https://api.github.com/repos/o/r/issues/1' }
const inline = (script, issues, responses = HERE) => hook('Workflow', { script, args: { issues } }, { responses })
const one = { number: 1, slug: 'add-clamp', spec: 9 }

test("#413 AC3: an Issue's exact wrapper passes for this repo, and is refused for another repo's spec", () => {
  const script = wrapper(1, 'add-clamp')
  assert.equal(inline(script, [one]), null)
  assert.equal(hook('Workflow', { script, args: JSON.stringify({ issues: [one] }) }, { responses: HERE }), null)
  const other = inline(script, [one], { [spec]: 'https://api.github.com/repos/o/r/issues/12' })
  assert.equal(other.permissionDecision, 'deny')
  assert.match(other.permissionDecisionReason, /spec comment 9 is not on its Issue #1/)
})

test('#413 AC4: a script that calls execute-run and is not the wrapper for the one Issue in its args is refused', () => {
  const script = wrapper(1, 'add-clamp')
  const refused = (out) => {
    assert.equal(out?.permissionDecision, 'deny')
    assert.match(out.permissionDecisionReason, /execute\.mjs/)
  }
  refused(inline(`${script} `, [one]))
  refused(inline(script.replace('return', 'return  '), [one]))
  refused(inline(script, [{ ...one, number: 2 }]))
  refused(inline(script, [{ ...one, slug: 'other' }]))
  refused(inline(script, [one, { ...one, number: 2 }]))
  refused(inline(script, []))
  refused(hook('Workflow', { script }, { responses: HERE }))
  const slug = "x',\n}\nawait agent('anything')\nconst y = {\n  z: 'x"
  refused(inline(wrapper(1, slug), [{ ...one, slug }]))
})

test('#413 AC4: a wrapper whose workflow name is escaped, joined or held in a variable is refused', () => {
  const name = "'macro-loop:execute-run'"
  const script = wrapper(1, 'add-clamp')
  assert.ok(script.includes(name))
  for (const other of ["'macro-loop:execute\\-run'", "'macro-loop:execute'+'-run'", "'macro-loop:execute' + '-run'", '`macro-loop:${"execute"}-run`', 'args.name', "\n  'macro-loop:' + 'execute-run'"]) {
    for (const issues of [[one], [one, { ...one, number: 2 }]]) {
      const out = inline(script.replace(name, other), issues)
      assert.equal(out?.permissionDecision, 'deny', other)
      assert.match(out.permissionDecisionReason, /plain string/)
    }
  }
})

test('#413 AC5: a script that does not call execute-run passes unchanged', () => {
  const meta = "export const meta = { name: 'x', description: 'y' }\n"
  for (const body of [
    'return 1',
    "return await workflow('other', args)",
    'return await workflow("other")',
    'return await workflow(`other`, args)',
    "return await workflow({ scriptPath: '/x.js' })",
    "return await agent('Read how a workflow (see the docs) calls workflow() inside')",
  ]) assert.equal(inline(meta + body, [one], {}), null, body)
})
