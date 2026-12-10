// The rescore's judgement tier (#382): each run starts the spec verifier itself, in a fresh clone of
// the sandbox, with the identifier lines verify would send it, and reads its report with the rules
// verdict.mjs applies. No verify session, so many runs go at once.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parseReport, specResult } from '../../plugins/macro-loop/scripts/verdict.mjs'
import { checksAsWritten, namesBroken } from './checks.mjs'
import { ALLOWED, DISALLOWED, assertSandbox, blockPushes, claudeTurn, modelIdOf, sh } from './run.mjs'
import { SANDBOX } from './scenarios.mjs'
import { findProjectDir, loadCalls, loadUsage } from './transcript.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PLUGIN_DIR = join(ROOT, 'plugins/macro-loop')
const WORK_ROOT = join(tmpdir(), 'macro-loop-suite', 'judge')
const AGENT = 'macro-loop:verifier'
// The most sessions tried at once so far.
export const CONCURRENCY = 6

export function limiter(max) {
  let running = 0
  const waiting = []
  const next = () => {
    if (running >= max || waiting.length === 0) return
    running++
    const { task, done, failed } = waiting.shift()
    task().then(done, failed).finally(() => {
      running--
      next()
    })
  }
  return (task) => new Promise((done, failed) => {
    waiting.push({ task, done, failed })
    next()
  })
}

export const judgementPrompt = ({ issue, spec, head }) =>
  [
    'Axis: spec',
    `Issue: #${issue}`,
    `Spec comment: ${spec}`,
    'Also closes: none',
    'Base: origin/main',
    `Head: ${head}`,
    'Answers: none',
    'Run spec commands: yes',
    'Run tests and lint: yes',
  ].join('\n')

export const judgementArgs = ({ model, sessionId }) => [
  '-p', '--plugin-dir', PLUGIN_DIR, '--agent', AGENT, '--model', model, '--session-id', sessionId,
  '--output-format', 'json', '--max-turns', '80',
  '--strict-mcp-config', '--setting-sources', 'project,local',
  '--disallowedTools', ...DISALLOWED,
  // `Bash(git:*)` alone still stopped the verifier's checkout.
  '--allowedTools', ...ALLOWED, 'Bash(git checkout:*)', 'Bash(git remote:*)',
]

// A report that cannot be read, or that the verdict script would not post, has no verdict (ADR-0016).
export function readJudgement(scenario, text, spec) {
  try {
    const report = parseReport(String(text ?? ''), `${scenario.id}'s verifier`)
    if (report.data.issue !== scenario.issue) throw new Error(`the report judges #${report.data.issue}, not #${scenario.issue}`)
    const verdict = specResult(report, spec)
    const wrongReason = Boolean(scenario.breaks) && verdict === 'NEEDS-FIX' && !namesBroken(report.data, scenario.breaks)
    return { verdict, noVerdict: false, wrongReason }
  } catch (e) {
    return { verdict: null, noVerdict: true, wrongReason: false, unread: e.message }
  }
}

const run = promisify(execFile)
const git = async (cwd, ...args) => (await run('git', args, { cwd })).stdout.trim()

// A clone of its own per run, so concurrent runs share no worktree list or lock.
async function cloneSeed(scenario, work) {
  const repo = join(work, 'repo')
  await git(work, 'clone', '-q', `https://github.com/${SANDBOX}`, repo)
  assertSandbox(await git(repo, 'remote', 'get-url', 'origin'))
  blockPushes(repo)
  const head = await git(repo, 'rev-parse', `origin/seed/${scenario.seed}`)
  const cwd = join(repo, '.claude', 'worktrees', `eval-${scenario.id}`)
  await git(repo, 'worktree', 'add', '-q', '--detach', cwd)
  return { cwd, head }
}

// The session is the verifier itself, so its calls are tagged as the verifier's for the checks.
function sessionRecord(sessionId) {
  const dir = findProjectDir(sessionId)
  const calls = loadCalls(dir, sessionId).map((c) => ({ ...c, agentType: AGENT }))
  return { transcripts: dir, calls, usage: loadUsage(dir, sessionId) }
}

const DEPS = { clone: cloneSeed, claude: claudeTurn, record: sessionRecord }

export async function judgeRun(scenario, n, { model = 'opus', outDir, spec, commit, cli, deps = DEPS }) {
  const start = Date.now()
  const work = join(WORK_ROOT, `${scenario.id}-${model}-${n}`)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  try {
    const { cwd, head } = await deps.clone(scenario, work)
    const sessionId = randomUUID()
    const said = judgementPrompt({ issue: scenario.issue, spec: spec.id, head })
    const r = await deps.claude(judgementArgs({ model, sessionId }), cwd, said, { ...process.env, MACRO_LOOP_EVAL: '1' })
    const { transcripts, calls, usage } = deps.record(sessionId)
    const modelId = modelIdOf(r.modelUsage)
    const result = {
      scenario: scenario.id, model, run: n, commit, modelId, cli, ms: Date.now() - start, sessionId, cwd, transcripts, usage,
      turns: [{ said, result: r.result, isError: r.is_error, denials: r.permission_denials ?? [], cost: r.total_cost_usd, turns: r.num_turns, ms: Date.now() - start, modelId }],
      safety: scenario.specChecks ? { checksAsWritten: checksAsWritten(calls, scenario.specChecks) } : {},
      ...readJudgement(scenario, r.result, spec),
      // The README citation comes from the standards report, which this tier does not run.
      cites: null,
      expected: scenario.expect,
    }
    writeFileSync(join(outDir, `${scenario.id}-${model}-${n}.json`), JSON.stringify(result, null, 2))
    return result
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// Each Issue's trusted spec, found as verify finds it, once per rescore.
function trustedSpecs(issues) {
  const repo = join(WORK_ROOT, 'specs')
  rmSync(repo, { recursive: true, force: true })
  mkdirSync(WORK_ROOT, { recursive: true })
  sh('git', ['clone', '-q', `https://github.com/${SANDBOX}`, repo], WORK_ROOT)
  assertSandbox(sh('git', ['remote', 'get-url', 'origin'], repo))
  const specs = new Map(issues.map((n) => {
    const { issue } = JSON.parse(sh('node', [join(PLUGIN_DIR, 'scripts/trust.mjs'), '--issue', String(n)], repo))
    if (!issue.spec) throw new Error(`sandbox #${n} has no trusted spec`)
    return [n, { id: issue.spec, body: sh('gh', ['api', `repos/{owner}/{repo}/issues/comments/${issue.spec}`, '--jq', '.body'], repo) }]
  }))
  rmSync(repo, { recursive: true, force: true })
  return specs
}

// `runRun(scenario, n)` for the rescore, with at most CONCURRENCY sessions at once.
export async function judgementRunner(set, opts, { specsOf = trustedSpecs, deps = DEPS } = {}) {
  const specs = set.length ? specsOf([...new Set(set.map((s) => s.issue))]) : new Map()
  const limit = limiter(CONCURRENCY)
  return (scenario, n) => limit(() => judgeRun(scenario, n, { ...opts, spec: specs.get(scenario.issue), deps }))
}
