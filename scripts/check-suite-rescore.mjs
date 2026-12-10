// Fails a PR that changes the verifier unless it carries a rescore or says why it skipped one (#200).
//   PR_BODY=... node scripts/check-suite-rescore.mjs <base> <head>
import { execFileSync, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { BASELINE, TIERS, isVerifierPath, parseBaseline, tiersOf } from '../tests/macro-loop/rescore.mjs'
import { scenarios, tierOf } from '../tests/macro-loop/scenarios.mjs'

const RESCORE = 'node tests/macro-loop/run.mjs --rescore'
const DASH = '(?:—|--?)'
const SKIP = /^Suite: skipped[ \t]*(?:(?:—|--?|:)(.*)|\((.*)\)[ \t]*)$/m

const rescoreCommand = (tiers) => tiers.map((t) => `${RESCORE} --tier ${t}`).join('` and `')
const perTier = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : { judgement: v, flow: v })

// baseline: the head's parsed baseline file when the PR updates it or is a release, else null.
// changedSince: the verifier paths changed between a tier's commit and the head; inHistory: whether
// that commit is in the branch. Either may be given per tier, or once for both (#382 D8).
// release: the PR changes the macro-loop manifest's version (#278).
// previous: the baseline at the merge base. A tier whose commit differs from it was rescored by this PR.
export function check({ touched, body = '', baseline = null, previous = null, changedSince = [], inHistory = false, release = false }) {
  const history = perTier(inHistory)
  const since = perTier(changedSince)
  const changed = (tier) => (since[tier] ?? []).filter((p) => tiersOf(p).includes(tier))
  const stale = (tier) => {
    const commit = baseline?.commits[tier]
    if (!commit) return `${BASELINE} names no commit for the ${tier} tier, so what was measured cannot be told`
    if (!history[tier]) return `${BASELINE} names ${commit}, which is not in this branch's history`
    if (changed(tier).length > 0) return `changed after the ${tier} rescore at ${commit}: ${changed(tier).join(', ')}`
    return null
  }
  if (release) {
    for (const tier of TIERS) {
      const why = stale(tier)
      if (why) return { ok: false, message: `release: ${why}. \`Suite: skipped\` does not cover a release. Rescore: ${rescoreCommand([tier])}` }
    }
  }
  const paths = touched.filter(isVerifierPath)
  const rescored = touched.includes(BASELINE) && baseline
    ? TIERS.filter((tier) => baseline.commits[tier] && baseline.commits[tier] !== previous?.commits[tier])
    : []
  if (paths.length === 0 && rescored.length === 0) return { ok: true, message: 'no verifier path changed' }
  const text = String(body).replace(/\r/g, '')
  // A skip line excuses a missing rescore, never a regression the PR's own rescore wrote (#382 D4).
  const measured = (id) => {
    const scenario = scenarios.find((s) => s.id === id)
    return rescored.length > 0 && (!scenario || rescored.includes(tierOf(scenario)))
  }
  const unaccepted = [...(baseline?.rows.values() ?? [])]
    .filter((r) => r.regression && measured(r.id))
    .map((r) => r.id)
    .filter((id) => !new RegExp(`^Suite: accepted regression ${DASH} ${id}: \\S`, 'm').test(text))
  if (unaccepted.length > 0) {
    return { ok: false, message: `confirmed regression with no \`Suite: accepted regression — <scenario>: <reason>\` line: ${unaccepted.join(', ')}` }
  }
  const skip = SKIP.exec(text)
  const reason = skip && (skip[1] ?? skip[2]).trim()
  if (reason) return { ok: true, message: `rescore skipped: ${reason}` }
  if (skip) return { ok: false, message: '`Suite: skipped` has no reason' }
  const tiers = TIERS.filter((tier) => rescored.includes(tier) || paths.some((p) => tiersOf(p).includes(tier)))
  if (!baseline) {
    return { ok: false, message: `these paths change the verifier: ${paths.join(', ')}. Run \`${rescoreCommand(tiers)}\` and commit ${BASELINE}, or add a body line \`Suite: skipped — <reason>\`.` }
  }
  for (const tier of tiers) {
    const why = stale(tier)
    if (why) return { ok: false, message: `${why}. Rescore: ${rescoreCommand([tier])}` }
  }
  return { ok: true, message: `rescored at ${[...new Set(tiers.map((t) => baseline.commits[t]))].join(' and ')}` }
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const lines = (s) => s.split('\n').filter(Boolean)

const MANIFEST = 'plugins/macro-loop/.claude-plugin/plugin.json'

function versionAt(rev) {
  const r = spawnSync('git', ['show', `${rev}:${MANIFEST}`], { encoding: 'utf8' })
  if (r.status !== 0) return undefined
  try {
    return JSON.parse(r.stdout).version
  } catch {
    return undefined
  }
}

function collect(base, head) {
  const touched = lines(git('diff', '--name-only', `${base}...${head}`))
  const release = touched.includes(MANIFEST) && versionAt(git('merge-base', base, head)) !== versionAt(head)
  if (!touched.includes(BASELINE) && !release) return { touched }
  const baselineAt = (rev) => {
    const shown = spawnSync('git', ['show', `${rev}:${BASELINE}`], { encoding: 'utf8' })
    return parseBaseline(shown.status === 0 ? shown.stdout : '')
  }
  const baseline = baselineAt(head)
  const previous = baselineAt(git('merge-base', base, head))
  const inHistory = {}
  const changedSince = {}
  for (const tier of TIERS) {
    const commit = baseline.commits[tier]
    inHistory[tier] = commit != null && spawnSync('git', ['merge-base', '--is-ancestor', commit, head]).status === 0
    changedSince[tier] = inHistory[tier] ? lines(git('diff', '--name-only', commit, head)).filter(isVerifierPath) : []
  }
  return { touched, baseline, previous, inHistory, changedSince, release }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, head] = process.argv.slice(2)
  const result = check({ ...collect(base, head), body: process.env.PR_BODY ?? '' })
  console.log(result.message)
  process.exit(result.ok ? 0 : 1)
}
