#!/usr/bin/env node
// Picks the Issues one `goal` run carries (#111) and renders its report. Which Issues run, and from
// which stage, is decided here in code, from the stages stage.mjs gives (#39).
//
//   node execute.mjs [<n> ...]      the candidates, as one JSON line: {base, since, run, left}. Each one in
//                                   `run` has the `script` that starts its own workflow run (#413);
//                                   `since` is the time this ran, for verdict.mjs --since (#426)
//   node execute.mjs --report <file> the report table for the results in <file> (JSON)
//
// Run it in the repo's checkout, like stage.mjs. It reads only. On any failure it prints
// nothing and exits non-zero with the error.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isMain } from './is-main.mjs'
import { parseArgs } from 'node:util'
import { api, findPr, list, runContext, stageOfIssue } from './stage.mjs'
import { slugOf, wrapper } from './run-wrapper.mjs'
import { answersOf, prState, specOf } from './trust.mjs'

// The stages a machine can carry on without a person.
export const START = ['implement', 'open-pr', 'verify']
const UNTRUSTED = 'the PR author is not trusted: verify it with /macro-loop:verify'
const NO_PLACEMENT = 'the spec has UI: yes and no Placement: line: choose one with /macro-loop:grilling'

const lower = (login) => String(login ?? '').toLowerCase()

// A spec body's UI lines (#115): 'none' (not a UI Issue), 'missing' (UI: yes, no Placement:) or 'placed'.
export function uiState(body) {
  const text = String(body ?? '')
  if (!/^UI: yes\s*$/m.test(text)) return 'none'
  return /^Placement:\s*\S/m.test(text) ? 'placed' : 'missing'
}

const rank = (row) => (row.stage === 'resumable' ? 0 : row.gate ? 1 : 2)

// One row per Issue not done, with the stage stageFor gives it: what a person must do comes
// first, then the least recently updated. An Issue that cannot be read is an `error` row.
export function stageRows(issues, stageFor) {
  return issues
    .map((i) => {
      let result
      try {
        result = stageFor(i)
      } catch (e) {
        result = { stage: 'error', why: e.message, gate: true }
      }
      return { number: i.number, ...result, updated: i.updated_at }
    })
    .filter((row) => row.stage !== 'done')
    .sort((a, b) => rank(a) - rank(b) || a.updated.localeCompare(b.updated))
}

// The open Issues among a row's blockers (#307): a blocker's Issue closes when its PR merges.
const waitsFor = (r) => (r.blockers ?? []).filter((b) => b.state === 'open').map((b) => `#${b.number}`)

// rows: {number, stage, why, prAuthor, ui?, blockers?: [{number, state}]}. given: Issue numbers in the order the user named them.
export function candidates(rows, { trusted, given = null }) {
  const by = new Map(rows.map((r) => [r.number, r]))
  const picked = given ? given.map((n) => by.get(n) ?? { number: n, stage: null }) : rows.filter((r) => START.includes(r.stage))
  const run = []
  const left = []
  for (const r of picked) {
    const waits = waitsFor(r)
    if (r.stage === null) left.push({ number: r.number, stage: null, reason: 'not an open Issue that status checked' })
    else if (waits.length) left.push({ number: r.number, stage: r.stage, reason: `waits for ${waits.join(', ')} to merge` })
    else if (!START.includes(r.stage)) left.push({ number: r.number, stage: r.stage, reason: `stage ${r.stage} needs a person: ${r.why}` })
    else if (r.prAuthor && !trusted.includes(lower(r.prAuthor))) left.push({ number: r.number, stage: r.stage, reason: UNTRUSTED })
    else if (r.stage === 'implement' && r.ui === 'missing') left.push({ number: r.number, stage: r.stage, reason: NO_PLACEMENT })
    else run.push({ ...r, start: r.stage })
  }
  return { run, left }
}

// The commands a spec's `check: cmd` criteria name, in order.
export const specCommands = (body) => [...String(body ?? '').matchAll(/check: cmd `([^`]+)`/g)].map((m) => m[1])

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

function person(e) {
  if (e.left) return `Left out: ${e.left}`
  const failed = [e.implement, e.openPr].find((s) => s && !s.ok)
  if (failed) return 'Read why and decide'
  const v = e.verify?.verdict
  if (v === 'PASS') return 'Read the verdict, mark the draft PR "Ready for review", then merge it'
  if (v === 'NEEDS-FIX') return `Read the verdict, then run \`/macro-loop:goal ${e.number}\` to fix it`
  if (v === 'INCONCLUSIVE') return 'Fix what kept the checks from running, then verify again'
  return 'Read why and decide'
}

const done = (s, ok) => (s ? (s.ok ? `✓ ${ok(s)}` : `✗ ${s.reason}`) : '·')

// entries: {number, start, implement?, openPr?, verify?, left?}; a stage before `start` did not run.
export function report(entries) {
  const head = ['| Issue | implement | open-pr | verify | What a person does |', '|---|---|---|---|---|']
  const rows = entries.map((e) => {
    const before = (stage) => e.start && START.indexOf(stage) < START.indexOf(e.start)
    const impl = before('implement') ? 'not run' : done(e.implement, (s) => s.branch)
    const pr = before('open-pr') ? 'not run' : done(e.openPr, (s) => `PR #${s.pr}`)
    const ver = e.verify ? (e.verify.verdict === 'PASS' ? '✓ PASS' : `✗ ${e.verify.verdict}`) : '·'
    return `| #${e.number} | ${[impl, pr, ver, person(e)].map(cell).join(' | ')} |`
  })
  return `${[...head, ...rows].join('\n')}\n`
}

function git(args) {
  const r = spawnSync('git', args, { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : ''
}

// The local branch `implement` made for Issue n: named <n>-*, newest first.
const branchOf = (n) => git(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', `refs/heads/${n}-*`]).split('\n').filter(Boolean)[0] ?? null

// GitHub's "blocked by" Issue dependencies; a failed read throws, so no Issue runs on a guess.
const blockersOf = (n) => list(`repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by?per_page=100`).map((i) => ({ number: i.number, state: i.state }))

function decide(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: { report: { type: 'string' } }, allowPositionals: true })
  if (values.report) return report(JSON.parse(readFileSync(values.report, 'utf8')))
  if (!positionals.every((p) => /^#?\d+$/.test(p))) throw new Error('Issue numbers only, such as 61 or #61')
  const given = positionals.length ? positionals.map((p) => Number(p.replace('#', ''))) : null

  const since = new Date().toISOString()
  const ctx = runContext()
  const issues = list('repos/{owner}/{repo}/issues?state=open&per_page=100').filter((i) => !i.pull_request)
  const wanted = given ? issues.filter((i) => given.includes(i.number)) : issues
  // The trusted spec of an Issue, read once: its id and body.
  const specs = new Map()
  const specOfIssue = (n) => {
    if (!specs.has(n)) {
      const id = specOf(list(`repos/{owner}/{repo}/issues/${n}/comments`), ctx.trusted)
      specs.set(n, { id, body: id ? api([`repos/{owner}/{repo}/issues/comments/${id}`]).body : '' })
    }
    return specs.get(n)
  }
  const rows = stageRows(wanted, (i) => stageOfIssue(i.number, i, ctx))
    .map((r) => {
      const pr = findPr(r.number, ctx.prs, ctx.defaultBranch)
      const ui = r.stage === 'implement' ? uiState(specOfIssue(r.number).body) : 'none'
      const blockers = given || START.includes(r.stage) ? blockersOf(r.number) : []
      return { number: r.number, stage: r.stage, why: r.why, prAuthor: pr?.state === 'open' ? pr.user?.login : null, ui, blockers }
    })
  const { run, left } = candidates(rows, { trusted: ctx.trusted, given })
  for (const r of run) {
    r.slug = slugOf(wanted.find((i) => i.number === r.number).title)
    r.script = wrapper(r.number, r.slug)
    const spec = specOfIssue(r.number)
    r.spec = spec.id
    r.commands = spec.id ? specCommands(spec.body) : []
    r.design = uiState(spec.body) !== 'none'
    const pr = findPr(r.number, ctx.prs, ctx.defaultBranch)
    if (pr?.state === 'open') {
      const comments = list(`repos/{owner}/{repo}/issues/${pr.number}/comments`)
      const s = prState(pr, comments, ctx.trusted)
      r.pr = { number: pr.number, head: s.head, round: s.round, branch: pr.head.ref, answersLine: answersOf(comments, ctx.trusted).answersLine }
    } else r.pr = null
    r.branch = r.pr?.branch ?? branchOf(r.number)
  }
  return `${JSON.stringify({ base: ctx.defaultBranch, since, run, left })}\n`
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(decide(process.argv.slice(2)))
  } catch (e) {
    process.stderr.write(`execute.mjs: ${e.message}\n`)
    process.exitCode = 1
  }
}
