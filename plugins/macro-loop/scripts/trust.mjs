#!/usr/bin/env node
// Decides trust for the macro-loop skills the same way every time (#39): the config on
// the default branch over the init template's defaults, the trusted logins, and, when
// asked, an Issue's spec comment and a PR's author, last verdict (its id, result and the
// head SHA it judged, null for a verdict written before the SHA was recorded), round and the
// answers to its findings, each with the head its round judged, and the verifiers' Answers line,
// and its newest trusted security comment with the head it judged (#343).
// On a tracking Issue it also lists the trusted queue items with the id of their answer
// (`issue.queue`) and names the ones it left out (`issue.queueWarnings`), each child's record
// (`issue.records`, `issue.recordWarnings`) and the summary comment's id (`issue.summary`).
// On an Issue with mockup rounds it lists their trusted comments, oldest first (`issue.mockups`, #395).
//
//   node trust.mjs [--issue <n>] [--pr <n>]
//
// With --pr alone, the Issue is the one the PR's body closes.
//
// Run it in the repo's checkout: `gh` fills in {owner}/{repo} from there. It prints one
// JSON object on one line. On any failure it prints nothing and exits non-zero.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isMain } from './is-main.mjs'
import { parseArgs } from 'node:util'

// The line that links a PR to the Issue it implements; stage.mjs and status.mjs import it.
export const CLOSES = /^\s*closes\s+#(\d+)\b/im
// Every Issue a PR's body closes, in order.
export const closesAll = (body) => [...String(body ?? '').matchAll(new RegExp(CLOSES.source, 'gim'))].map((m) => Number(m[1]))
const SPEC = '<!-- macro-loop:spec -->'
const VERDICT = '<!-- macro-loop:verify round='
// A verdict comment's first line, as verdict.mjs writes it (the sha is missing on an older
// one), and its heading. The scenario suite's checks import these too.
export const VERDICT_MARKER = /^<!-- macro-loop:verify round=(\d+)(?: sha=([0-9a-f]{7,40}))? -->$/
export const VERDICT_HEADING = /^## Verify: (PASS|NEEDS-FIX)\b/m
export const verdictMarker = (body) => VERDICT_MARKER.exec(String(body ?? '').split(/\r?\n/)[0])
// A security comment's first line, as `verdict.mjs --security` writes it (#343).
const SECURITY = '<!-- macro-loop:security '
const SECURITY_MARKER = /^<!-- macro-loop:security sha=([0-9a-f]{7,40}) -->$/
export const CONFIG_FILE = '.github/macro-loop.json'
const TEMPLATE = new URL('../skills/init/templates/macro-loop.json', import.meta.url)
const CONFIG = `repos/{owner}/{repo}/contents/${CONFIG_FILE}`

function gh(args) {
  const r = spawnSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
  if (r.error) throw r.error
  return r
}

export function api(args) {
  const r = gh(args)
  if (r.status !== 0) throw new Error(`gh api ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`)
  return JSON.parse(r.stdout)
}

// The contents API without a ref reads the default branch, so a list on a PR's branch
// or in the working tree has no effect. A 404 means the default branch has no file.
function readConfig() {
  const r = gh([CONFIG])
  if (r.status !== 0) {
    if (/HTTP 404/.test(r.stderr)) return null
    throw new Error(`gh api ${CONFIG} failed: ${r.stderr.trim()}`)
  }
  const text = Buffer.from(JSON.parse(r.stdout).content, 'base64').toString('utf8')
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new Error(`.github/macro-loop.json on the default branch is not valid JSON: ${e.message}`)
  }
}

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

// A key the file sets overrides the default; a key it leaves out keeps the default.
function merge(defaults, file) {
  if (!isObject(defaults) || !isObject(file)) return file === undefined ? defaults : file
  const out = { ...defaults }
  for (const [key, value] of Object.entries(file)) out[key] = merge(defaults[key], value)
  return out
}

const lower = (login) => String(login ?? '').toLowerCase()

function number(flag, value) {
  if (!/^\d+$/.test(value)) throw new Error(`--${flag} takes a number, not ${JSON.stringify(value)}`)
  return value
}

// The limits of one goal run (#221), set under `goal` in the config.
const GOAL_LIMITS = ['maxHeld', 'maxMinutes', 'maxChildren', 'maxParallel']
// The image providers `mockup` can call (#395 D5). The API key is never in the config (D7).
export const MOCKUP_PROVIDERS = ['google', 'openai']

// What is the same for every Issue and PR in a run: stage.mjs builds it once and passes it on.
export function trustContext() {
  const file = readConfig()
  const config = merge(JSON.parse(readFileSync(TEMPLATE, 'utf8')), file ?? {})
  if (!Array.isArray(config.trusted)) throw new Error('`trusted` in .github/macro-loop.json must be a list of logins')
  for (const key of GOAL_LIMITS) {
    const v = config.goal?.[key]
    if (!Number.isInteger(v) || v < 1) throw new Error(`\`goal.${key}\` in .github/macro-loop.json must be a positive integer`)
  }
  if (typeof config.security?.waitBeforeMerge !== 'boolean') throw new Error('`security.waitBeforeMerge` in .github/macro-loop.json must be true or false')
  const { provider, model } = config.mockup ?? {}
  if (provider !== null && !MOCKUP_PROVIDERS.includes(provider)) throw new Error(`\`mockup.provider\` in .github/macro-loop.json must be null or one of ${MOCKUP_PROVIDERS.join(', ')}`)
  if (provider !== null && !(typeof model === 'string' && model.trim())) throw new Error('`mockup.model` in .github/macro-loop.json must name a model when `mockup.provider` is set')
  const repo = api(['repos/{owner}/{repo}'])
  // In a GitHub Actions job nobody runs the skill, and the job's token cannot read /user:
  // only the list counts (ADR-0021, #346).
  const context = (logins) => ({ configFile: file !== null, config, trusted: [...new Set(logins.map(lower))], defaultBranch: repo.default_branch })
  if (process.env.GITHUB_ACTIONS === 'true') return context(config.trusted)
  // Who is trusted (reference/github.md): you, plus the list, or without one the owner when a person owns the repo.
  const others = config.trusted.length > 0 ? config.trusted : repo.owner.type === 'User' ? [repo.owner.login] : []
  return context([api(['user']).login, ...others])
}

const trustedMarked = (comments, trusted, marker) =>
  comments.filter((c) => trusted.includes(lower(c.user?.login)) && String(c.body ?? '').startsWith(marker))

export const specOf = (comments, trusted) => trustedMarked(comments, trusted, SPEC).at(-1)?.id ?? null

// The PR's trusted verdict comments, oldest first: prState and verdict.mjs read the last one from here.
export const verdictsOf = (comments, trusted) => trustedMarked(comments, trusted, VERDICT)

// `p` is a PR as the pulls API returns it, `comments` its comments.
export function prState(p, comments, trusted) {
  const verdicts = verdictsOf(comments, trusted)
  const security = trustedMarked(comments, trusted, SECURITY).at(-1)
  return {
    author: p.user.login,
    authorTrusted: trusted.includes(lower(p.user.login)),
    head: p.head.sha,
    base: p.base.ref,
    // The Issue a PR implements is the one its body closes (`Closes #<n>`, see verify).
    closes: closesAll(p.body)[0] ?? null,
    closesAll: closesAll(p.body),
    lastVerdict: verdicts.at(-1)?.id ?? null,
    lastVerdictResult: VERDICT_HEADING.exec(verdicts.at(-1)?.body ?? '')?.[1] ?? null,
    lastVerdictSha: verdictMarker(verdicts.at(-1)?.body)?.[2] ?? null,
    round: verdicts.length + 1,
    lastSecurity: security?.id ?? null,
    lastSecuritySha: SECURITY_MARKER.exec(String(security?.body ?? '').split(/\r?\n/)[0])?.[1] ?? null,
  }
}

const ANSWER_MARKER = /^<!-- macro-loop:answer round=(\d+) -->$/
const ANSWER_LINE = /^- ((?:#\d+ )?[A-Z]+\d+) (wrong|intended|minor): (.*\S)\s*$/

// The head sha each round's trusted verdict judged; a verdict written without one gives none.
function verdictShas(comments, trusted) {
  const shas = new Map()
  for (const c of verdictsOf(comments, trusted)) {
    const m = verdictMarker(c.body)
    if (m) shas.set(Number(m[1]), m[2] ?? null)
  }
  return shas
}

// The verifiers' `Answers` identifier line (#198): each answer comment with the head its round
// judged. An answer whose round has no sha is left out, so its findings are reported again.
const answersLine = (answers) => [...new Set(answers.filter((a) => a.sha).map((a) => `${a.comment}@${a.sha}`))].join(', ') || 'none'

// Answers to verify findings (#196): a record only, never read by verdict.mjs. The later
// answer to the same round and finding wins; a line of another shape is named in a warning.
export function answersOf(comments, trusted) {
  const shas = verdictShas(comments, trusted)
  const answers = new Map()
  const warnings = []
  for (const c of trustedMarked(comments, trusted, '<!-- macro-loop:answer ')) {
    const [first, ...lines] = String(c.body).split(/\r?\n/)
    const round = ANSWER_MARKER.exec(first.trim())?.[1]
    if (!round) {
      warnings.push(`comment ${c.id}: the marker is not \`<!-- macro-loop:answer round=N -->\``)
      continue
    }
    for (const line of lines.filter((l) => l.trim())) {
      const m = ANSWER_LINE.exec(line)
      if (!m) warnings.push(`comment ${c.id}: "${line.trim()}" is not \`- <ID> <wrong|intended|minor>: <reason>\``)
      else answers.set(`${round} ${m[1]}`, { round: Number(round), id: m[1], category: m[2], reason: m[3], comment: c.id, sha: shas.get(Number(round)) ?? null })
    }
  }
  const list = [...answers.values()]
  return { answers: list, answerWarnings: warnings, answersLine: answersLine(list) }
}

const QUEUE_MARKER = /^<!-- macro-loop:queue id=(\d+)\.(\d+) -->$/
export const QUEUE_TYPES = ['choice', 'diagnostic', 'ambiguity', 'access', 'approval']
const QUEUE_LINES = ['Child', 'Type', 'Question', 'Recommended', 'Blocks']

const QUEUE_ANSWER_MARKER = /^<!-- macro-loop:queue-answer id=(\d+\.\d+) -->$/

// What is wrong with one queue comment, or null. `taken` holds the ids earlier items have.
function queueProblem(marker, fields, taken) {
  if (!marker) return 'the marker is not `<!-- macro-loop:queue id=<child>.<n> -->`'
  const missing = QUEUE_LINES.find((f) => !fields[f])
  if (missing) return `no \`${missing}:\` line`
  if (!QUEUE_TYPES.includes(fields.Type)) return `Type "${fields.Type}" is not one of ${QUEUE_TYPES.join(', ')}`
  if (fields.Child !== `#${marker[1]}`) return `Child "${fields.Child}" is not #${marker[1]}, the child in the id`
  if (taken.has(`${marker[1]}.${marker[2]}`)) return `the id ${marker[1]}.${marker[2]} is taken by an earlier item`
  return null
}

// The questions a goal run holds for the person (#218), on its tracking Issue: one comment
// per item, `<!-- macro-loop:queue id=<child>.<n> -->` first, then a line each for Child
// (`#<n>`), Type, Question, Recommended and Blocks. An item that is not valid, or whose id
// an earlier item already has, is left out and named in a warning. The person's answer (#219)
// is a comment starting `<!-- macro-loop:queue-answer id=<id> -->`: an item's `answer` is the
// newest one's comment id, or null. An answer with no item, or a bad marker, is named in a warning.
export function queueOf(comments, trusted) {
  const queue = []
  const warnings = []
  for (const c of trustedMarked(comments, trusted, '<!-- macro-loop:queue ')) {
    const [first, ...lines] = String(c.body).split(/\r?\n/)
    const marker = QUEUE_MARKER.exec(first.trim())
    const fields = {}
    for (const l of lines) {
      const m = /^(\w+):\s*(\S.*?)\s*$/.exec(l)
      if (m) fields[m[1]] ??= m[2]
    }
    const problem = queueProblem(marker, fields, new Set(queue.map((q) => q.id)))
    if (problem) warnings.push(`comment ${c.id}: ${problem}`)
    else queue.push({ id: `${marker[1]}.${marker[2]}`, comment: c.id, child: Number(marker[1]), type: fields.Type, question: fields.Question, answer: null })
  }
  for (const c of trustedMarked(comments, trusted, '<!-- macro-loop:queue-answer ')) {
    const id = QUEUE_ANSWER_MARKER.exec(String(c.body).split(/\r?\n/)[0].trim())?.[1]
    const item = queue.find((q) => q.id === id)
    if (item) item.answer = c.id
    else warnings.push(`comment ${c.id}: ${id ? `the answer is for ${id}, which has no queue item` : 'the marker is not `<!-- macro-loop:queue-answer id=<child>.<n> -->`'}`)
  }
  return { queue, queueWarnings: warnings }
}

const RECORD_MARKER = /^<!-- macro-loop:record child=(\d+) -->$/

// A goal run's record of each child on its tracking Issue (#220): one comment per child,
// `<!-- macro-loop:record child=<n> -->` first. The newest trusted one of a child is its record;
// a record with another marker shape is named in a warning.
export function recordsOf(comments, trusted) {
  const records = new Map()
  const warnings = []
  for (const c of trustedMarked(comments, trusted, '<!-- macro-loop:record ')) {
    const child = RECORD_MARKER.exec(String(c.body).split(/\r?\n/)[0].trim())?.[1]
    if (child) records.set(Number(child), c.id)
    else warnings.push(`comment ${c.id}: the marker is not \`<!-- macro-loop:record child=<n> -->\``)
  }
  return { records: [...records].map(([child, comment]) => ({ child, comment })), recordWarnings: warnings }
}

// The goal run's summary comment: the newest trusted one, so a resume edits it and posts no second.
export const summaryOf = (comments, trusted) => trustedMarked(comments, trusted, '<!-- macro-loop:summary -->').at(-1)?.id ?? null

// The mockup rounds posted on an Issue (#395): trusted comments starting with the mockup marker, oldest first.
export const mockupsOf = (comments, trusted) => trustedMarked(comments, trusted, '<!-- macro-loop:mockup ').map((c) => c.id)

export const comments = (n) => api(['--paginate', '--slurp', `repos/{owner}/{repo}/issues/${n}/comments`]).flat()

function decide(argv) {
  const { values } = parseArgs({ args: argv, options: { issue: { type: 'string' }, pr: { type: 'string' } } })
  const issue = values.issue && number('issue', values.issue)
  const pr = values.pr && number('pr', values.pr)

  const { configFile, config, trusted } = trustContext()
  const out = { configFile, config, trusted }
  let issueNumber = issue
  if (pr) {
    const p = api([`repos/{owner}/{repo}/pulls/${pr}`])
    const prComments = comments(pr)
    out.pr = { number: Number(pr), ...prState(p, prComments, trusted), ...answersOf(prComments, trusted) }
    issueNumber ||= out.pr.closes && String(out.pr.closes)
  }
  if (issueNumber) {
    const issueComments = comments(issueNumber)
    const queue = queueOf(issueComments, trusted)
    const records = recordsOf(issueComments, trusted)
    const summary = summaryOf(issueComments, trusted)
    const mockups = mockupsOf(issueComments, trusted)
    // The queue, record and summary keys appear only on an Issue that has such comments: a tracking Issue.
    // So does `mockups`, on an Issue with mockup rounds.
    out.issue = {
      number: Number(issueNumber),
      spec: specOf(issueComments, trusted),
      ...(queue.queue.length || queue.queueWarnings.length ? queue : {}),
      ...(records.records.length || records.recordWarnings.length ? records : {}),
      ...(summary ? { summary } : {}),
      ...(mockups.length ? { mockups } : {}),
    }
  }
  return out
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(decide(process.argv.slice(2)))}\n`)
  } catch (e) {
    process.stderr.write(`trust.mjs: ${e.message}\n`)
    process.exitCode = 1
  }
}
