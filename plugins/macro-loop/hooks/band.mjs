// The band's logic (#108): events in, state out, rows out, columns laid out. Pure and
// import-free, so it runs both under node --test and in the mod environment, which has no
// Node. Every export tolerates garbage, never throws and never mutates its arguments.
//
// State = { cur, waiting }: cur is the Run the band shows first, waiting the other Issues this
// session touched (oldest first, one per Issue, never cur's) (D3); a done one leaves at the
// next turn.
//
// A goal is not a Run: state.goal = { issue, done, total, merge, running, since, idleSince } is
// its row, shown first, with the Runs of its children under it. State without a goal has no key.
// `hidden: true` hides that row (#409): `goal` was given ordinary Issues, so there is no goal
// to count. A tracking Issue seen later brings it back.
//
// A Run is held (#240) while a goal is in the band and its Issue waits on the goal's question
// round: its stage check says a decision is needed, or run.held marks the needs-decision label.
//
// A Run also keeps the GitHub ids it observed (D15): its PR, the Issue's spec comment, and the
// PR's last verdict. Given the repo, rows() turns them into links.
//
// A Run a `goal` run's workflow carries (#239) has `carried: true`: it shows as worked on, whoever's
// turn it is, until the band sees its result.
//
// `seen: true` (#417): the session read the Run's Issue, so a failed check of it keeps its row.
//
// state.agents = [{ id, issue, kind, running }] (#433): the verifiers (`verify`) and security
// reviewers (`review`) the session started in the background, each on the Issue of the row it was
// placed on. An ended one stays, as a reviewer that waits for agents of its own goes on later.
// State without one has no key. `run.review: true` marks a `wait` for the security review.

export const SKILLS = ['triage', 'grilling', 'research', 'spec', 'implement', 'open-pr', 'verify', 'goal']
export const STAGES = ['triage', 'grilling', 'implement', 'open-pr', 'verify', 'resumable', 'wait', 'merge', 'stop', 'done', 'goal']
// D16: the track's six cells, and the cell each stage or skill sits on.
export const TRACK = ['triage', 'grilling', 'implement', 'open-pr', 'verify', 'merge']
const POS = { triage: 0, wait: 0, resumable: 0, grilling: 1, research: 1, spec: 1, implement: 2, 'open-pr': 3, verify: 4, merge: 5 }
// D15: one column per GitHub document a row can link; the Issue itself is the row's number.
export const LINK_COLUMNS = ['spec', 'pr', 'verdict']
// D17: the columns in order, and the order whole columns drop in when the band is narrow.
export const COLUMNS = ['symbol', 'number', 'track', 'stage', 'action', 'round', 'time', ...LINK_COLUMNS]
const DROP = ['round', 'time', 'action', 'verdict', 'spec', 'pr', 'track']
// D3: rows shown before the rest fold into one '+N more' row.
export const MAX_ROWS = 4
// Wide enough for every elapsed time up to 23h59m, so the links after it stay put (D17).
const TIME_WIDTH = 6
// Cells between columns; the glue draws with the same value.
export const GAP = 2

const SKILL = /^macro-loop:([a-z-]+)$/
const SYMBOL = { run: '▶', you: '◆', other: '◇', unknown: '?', done: '✓' }
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g
// Stages that leave a run on the person's turn: a skill started after one starts a new run.
const STOPPED = ['merge', 'stop', 'resumable']
// stage.mjs's `wait` for the security review (security.waitBeforeMerge), not for a requester.
const REVIEW_WAIT = /^the security review for this head has not reported/
const SHA = /^[0-9a-f]{7,40}$/
// Owner and repo as GitHub names them, after an https, scp-like or ssh:// GitHub host.
const REMOTE = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com(?::\d+)?\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i

export const initial = () => ({ cur: null, waiting: [] })

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const posInt = (v) => Number.isInteger(v) && v > 0
const optNum = (v) => v === undefined || v === null || posInt(v)
const width = (s) => [...s].length

const newRun = (at) => ({
  issue: null, skill: null, stage: null, why: null, failed: false,
  pr: null, round: null, running: false, since: at, idleSince: null, done: false,
  spec: null, verdict: null, pos: null, carried: false, seen: false, head: null, review: null,
})

// What a Run adopts from its Issue's waiting entry.
const KEPT = ['pr', 'round', 'stage', 'spec', 'verdict', 'pos', 'held', 'head', 'review']

const same = (a, b) => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b)
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
}

// A working copy: reduce edits it freely, the caller's state stays untouched.
const copy = (s) => {
  const o = isObj(s) ? s : {}
  return {
    cur: isObj(o.cur) ? { ...o.cur } : null,
    waiting: Array.isArray(o.waiting) ? o.waiting.filter(isObj).map((w) => ({ ...w })) : [],
    ...(isObj(o.goal) ? { goal: { ...o.goal } } : {}),
    ...(Array.isArray(o.agents) ? { agents: o.agents.filter(isObj).map((a) => ({ ...a })) } : {}),
  }
}

const shortReason = (why) => {
  const w = typeof why === 'string' ? why : ''
  const n = /^(\d+) verdicts/.exec(w)
  if (n) return `NEEDS-FIX ${n[1]}×`
  if (/^more than one state label/.test(w)) return 'state labels conflict'
  if (/^no rule fits/.test(w)) return 'no rule fits'
  return 'read the Issue'
}

// An Issue keeps its row until it is done (D3, D10); a failed check of one the session never
// read, such as a mistyped number, is the current row's alone (#417 D4).
const keep = (run) => posInt(run.issue) && !run.done && (!run.failed || run.seen)

const takeWaiting = (s, issue) => {
  const i = s.waiting.findIndex((w) => w.issue === issue)
  return i < 0 ? null : s.waiting.splice(i, 1)[0]
}

const park = (s, run) => {
  takeWaiting(s, run.issue)
  s.waiting.push({ ...run, running: false })
}

const focus = (s, m, at) => {
  const c = s.cur
  if (c.issue === m) return
  if (c.issue === null || c.issue === undefined) {
    const w = takeWaiting(s, m)
    s.cur = { ...c, issue: m }
    if (!w) return
    for (const k of KEPT) if (s.cur[k] == null && w[k] != null) s.cur[k] = w[k]
    if (w.seen) s.cur.seen = true
    // Only a stage check changes a failed or done row, and the track waits with it (#417 D3, D6).
    if (w.failed || w.done) Object.assign(s.cur, { failed: w.failed, done: w.done, pos: w.pos })
    return
  }
  const w = takeWaiting(s, m)
  if (keep(c)) park(s, c)
  const base = w ?? newRun(at)
  s.cur = { ...base, skill: c.skill, running: c.running, since: c.since, issue: m, pos: base.failed || base.done ? base.pos : POS[c.skill] ?? base.pos }
}

// The goal's tracking Issue is the goal row alone (#237): a Run row drawn for it before it was
// known goes, and the Run it pushed aside is current again.
const dropRun = (s, issue) => {
  takeWaiting(s, issue)
  if (s.cur?.issue !== issue) return
  const { skill, running, since } = s.cur
  const prev = s.waiting.pop()
  s.cur = prev ? { ...prev, skill, running, since } : null
}

const runs = (s) => (s.cur ? [s.cur, ...s.waiting] : s.waiting)
const hasAgent = (agents, issue, kind) => posInt(issue) && agents.some((a) => a.running && a.issue === issue && a.kind === kind)
const headOf = (ev) => (typeof ev.head === 'string' && SHA.test(ev.head) ? ev.head : null)
// Either may be short, as `verify` may name a short sha.
const sameHead = (a, b) => Boolean(a && b) && (a.startsWith(b) || b.startsWith(a))
const carriedRun = (s, issue) => runs(s).find((r) => r.carried && r.issue === issue)
const endCarried = (run, at) => Object.assign(run, { carried: false, idleSince: at })

// #239 D3, D5: each Issue the run carries is worked on from its start cell; one with no row yet
// gets one, one that has a row keeps its documents.
const carry = (s, list, at) => {
  for (const item of Array.isArray(list) ? list : []) {
    if (!isObj(item) || !posInt(item.number) || POS[item.start] === undefined) continue
    let run = runs(s).find((r) => r.issue === item.number)
    if (!run) s.waiting.push(run = { ...newRun(at), issue: item.number })
    Object.assign(run, { skill: 'run', stage: null, why: null, failed: false, done: false, carried: true, seen: true, since: at, pos: POS[item.start] })
  }
}

const goalStage = (s, ev, at) => {
  if (ev.stage === 'done') {
    delete s.goal
    return
  }
  s.goal = { ...(s.goal ?? { running: false, since: at, idleSince: null }), issue: ev.issue, merge: ev.stage === 'merge', hidden: false }
  if (ev.stage === 'goal') dropRun(s, ev.issue)
  const n = /^(\d+) of (\d+) children done/.exec(String(ev.why ?? ''))
  if (n) Object.assign(s.goal, { done: Number(n[1]), total: Number(n[2]) })
}

// #409 D8: `goal` took up an ordinary Issue. Its Run starts here, unless a skill already started one.
const takeOrdinary = (s) => {
  if (!s.goal || s.goal.issue !== null || s.goal.hidden) return
  s.goal.hidden = true
  if (s.cur?.running) return
  if (s.cur && keep(s.cur)) park(s, s.cur)
  const { running, since, idleSince } = s.goal
  s.cur = { ...newRun(since), running, idleSince }
}

const step = (s, ev) => {
  const at = ev.at
  switch (ev.type) {
    case 'skill': {
      const name = typeof ev.skill === 'string' ? SKILL.exec(ev.skill)?.[1] : undefined
      if (!SKILLS.includes(name)) return
      if (name === 'goal') {
        if (s.cur?.running) Object.assign(s.cur, { running: false, idleSince: at })
        s.goal = { issue: null, hidden: false, done: 0, total: 0, merge: false, running: true, since: at, idleSince: null }
        return
      }
      const stopped = s.cur && !s.cur.running && (STOPPED.includes(s.cur.stage) || (s.cur.stage === 'wait' && s.cur.review))
      if (stopped || s.cur?.done || s.cur?.failed) {
        if (s.cur && keep(s.cur)) park(s, s.cur)
        s.cur = newRun(at)
      }
      s.cur ??= newRun(at)
      Object.assign(s.cur, { skill: name, stage: null, why: null, failed: false, done: false, running: true, since: at })
      if (POS[name] !== undefined) s.cur.pos = POS[name]
      return
    }
    case 'stage': {
      if (!optNum(ev.issue)) return
      if (ev.ok === true && ev.issue != null && (ev.stage === 'goal' || (s.goal?.issue === ev.issue && (ev.stage === 'merge' || ev.stage === 'done')))) {
        goalStage(s, ev, at)
        return
      }
      if (ev.issue != null) takeOrdinary(s)
      const m = ev.issue ?? s.cur?.issue ?? null
      const pos = runs(s).find((r) => m !== null && r.issue === m)?.pos
      s.cur ??= newRun(at)
      if (m !== null) focus(s, m, at)
      s.cur.held = false
      s.cur.carried = false
      if (ev.ok === true && STAGES.includes(ev.stage)) {
        const why = String(ev.why ?? '')
        const review = ev.stage === 'wait' && REVIEW_WAIT.test(why)
        Object.assign(s.cur, { stage: ev.stage, why, review, failed: false, done: false, seen: true })
        // D16: a stop keeps the last position seen; done fills the track.
        if (POS[ev.stage] !== undefined) s.cur.pos = review ? POS.merge : POS[ev.stage]
        if (ev.stage === 'done') {
          Object.assign(s.cur, { done: true, pos: TRACK.length })
          if (m !== null) takeWaiting(s, m)
        }
      } else {
        // A failed check says nothing new: the row keeps the position it had (#417 D3).
        Object.assign(s.cur, { failed: true, pos: pos ?? s.cur.pos })
      }
      return
    }
    case 'trust': {
      // --pr gives the PR, its round and last verdict; an Issue (--issue, or the one the PR
      // closes) its spec: undefined when the output named no Issue, null when it has none yet.
      if (!optNum(ev.pr) || !optNum(ev.issue) || (ev.pr == null && ev.issue == null)) return
      if (s.goal && ev.issue != null && (ev.tracking === true || s.goal.issue === ev.issue)) {
        Object.assign(s.goal, { issue: ev.issue, hidden: false })
        dropRun(s, ev.issue)
        return
      }
      // #239 D4: a carried Issue's PR check ends its working state, in its place.
      const c = ev.pr != null && ev.issue != null ? carriedRun(s, ev.issue) : null
      if (c) {
        endCarried(c, at)
        // #417 D5: its PR exists and its verdict is being settled; the next stage check says more.
        Object.assign(c, { pos: POS.verify, pr: ev.pr, head: headOf(ev), round: Number.isInteger(ev.round) && ev.round >= 0 ? ev.round : null, verdict: posInt(ev.verdict) ? ev.verdict : null })
        if (ev.spec !== undefined) c.spec = posInt(ev.spec) ? ev.spec : null
        return
      }
      if (!s.cur) return
      if (ev.issue != null) {
        focus(s, ev.issue, at)
        s.cur.seen = true
      }
      if (ev.pr != null) {
        Object.assign(s.cur, {
          pr: ev.pr,
          head: headOf(ev),
          round: Number.isInteger(ev.round) && ev.round >= 0 ? ev.round : null,
          verdict: posInt(ev.verdict) ? ev.verdict : null,
        })
      }
      if (ev.issue != null && ev.spec !== undefined) s.cur.spec = posInt(ev.spec) ? ev.spec : null
      return
    }
    case 'held': {
      if (!posInt(ev.issue)) return
      const r = [s.cur, ...s.waiting].find((x) => x?.issue === ev.issue)
      if (r) r.held = ev.held === true
      else if (ev.held === true) s.waiting.push({ ...newRun(at), issue: ev.issue, held: true })
      return
    }
    case 'execute':
      // Several ordinary Issues: their rows come from here, not from a stage check.
      if (s.goal?.issue === null) s.goal.hidden = true
      carry(s, ev.run, at)
      return
    case 'report':
      for (const r of runs(s)) if (r.carried) endCarried(r, at)
      return
    case 'pr': {
      // #417 D1, D2: only the Issue the PR's branch names gets it, and only on a row it has.
      const r = posInt(ev.pr) && posInt(ev.issue) ? runs(s).find((x) => x.issue === ev.issue) : null
      if (!r) return
      // A verdict and a head belong to their PR.
      if (r.pr !== ev.pr) Object.assign(r, { verdict: null, head: null })
      r.pr = ev.pr
      return
    }
    case 'agentStart': {
      // An agent that fits no row must not mark another Issue's (ADR-0016).
      if (typeof ev.id !== 'string' || !ev.id) return
      const review = ev.kind === 'review'
      const r = review ? runs(s).find((x) => sameHead(x.head, headOf(ev))) : runs(s).find((x) => posInt(ev.issue) && x.issue === ev.issue)
      if (!r || !posInt(r.issue)) return
      s.agents = [...(s.agents ?? []).filter((a) => a.id !== ev.id), { id: ev.id, issue: r.issue, kind: review ? 'review' : 'verify', running: true }]
      return
    }
    case 'agentTurn': {
      const a = s.agents?.find((x) => x.id === ev.id)
      if (a) a.running = true
      return
    }
    case 'agentEnd': {
      const a = s.agents?.find((x) => x.id === ev.id)
      if (!a?.running) return
      a.running = false
      const r = runs(s).find((x) => x.issue === a.issue)
      // The row was Claude's until now; a merge was the person's all along.
      const isClaudes = a.kind === 'verify' || r?.stage === 'wait'
      if (r && !r.running && isClaudes && !hasAgent(s.agents, a.issue, a.kind)) r.idleSince = at
      return
    }
    case 'merged':
      for (const r of runs(s)) if (posInt(ev.pr) && r.pr === ev.pr) Object.assign(r, { done: true, failed: false, carried: false, pos: TRACK.length })
      return
    case 'turnStart':
      if (s.goal && !s.goal.merge && !s.goal.hidden) s.goal.running = true
      s.waiting = s.waiting.filter((w) => !w.done)
      if (s.cur?.done) s.cur = s.waiting.pop() ?? null
      // A skill's own row (no stage since it started) goes on: the person answered it.
      else if (s.cur?.skill && s.cur.skill !== 'run' && s.cur.stage === null && !s.cur.failed) s.cur.running = true
      return
    case 'turnEnd':
      if (s.cur?.running) Object.assign(s.cur, { running: false, idleSince: at })
      if (s.goal?.running && !s.goal.hidden) Object.assign(s.goal, { running: false, idleSince: at })
      return
    case 'sessionEnd':
      if (ev.reason === 'clear' || ev.reason === 'resume') {
        Object.assign(s, initial())
        delete s.goal
        delete s.agents
      }
  }
}

export function reduce(state, ev) {
  try {
    if (!isObj(ev) || ev.agentId || typeof ev.type !== 'string' || !Number.isFinite(ev.at)) return state
    const s = copy(state)
    step(s, ev)
    return same(s, state) ? state : s
  } catch {
    return state
  }
}

// owner/repo from a remote URL (`git remote get-url origin`), or null for anything but GitHub.
export function repoOf(url) {
  try {
    if (typeof url !== 'string') return null
    const m = REMOTE.exec(url.trim())
    if (!m || [m[1], m[2]].some((n) => n === '.' || n === '..')) return null
    return { owner: m[1], repo: m[2] }
  } catch {
    return null
  }
}

const repoBase = (repo) => {
  if (!isObj(repo) || typeof repo.owner !== 'string' || typeof repo.repo !== 'string') return null
  const ok = repoOf(`https://github.com/${repo.owner}/${repo.repo}`)
  return ok && ok.owner === repo.owner && ok.repo === repo.repo ? `https://github.com/${ok.owner}/${ok.repo}` : null
}

// D15: a Run's documents, whatever its stage: each one whose id the session observed, null
// for one it did not. Labels are bracketed, so they read as documents beside the Issue number.
const linksOf = (run, base) => {
  const none = { spec: null, pr: null, verdict: null }
  if (!base) return none
  const issue = posInt(run.issue) ? run.issue : null
  const pr = posInt(run.pr) ? run.pr : null
  return {
    spec: issue && posInt(run.spec) ? { label: '[Spec]', href: `${base}/issues/${issue}#issuecomment-${run.spec}` } : null,
    pr: pr ? { label: `[PR#${pr}]`, href: `${base}/pull/${pr}` } : null,
    verdict: pr && posInt(run.verdict) ? { label: '[Verdict]', href: `${base}/pull/${pr}#issuecomment-${run.verdict}` } : null,
  }
}

// D16: the six cells, '' when no position was seen.
export function track(pos) {
  if (!Number.isInteger(pos) || pos < 0) return ''
  return TRACK.map((_, i) => (i < pos ? '●' : i === pos ? '◐' : '○')).join('')
}

const isHeld = (run) => run.held === true || (run.stage === 'grilling' && /^a decision is needed/.test(run.why ?? ''))

const since = (run, now, idle) => elapsed(now - (idle ? (run.idleSince ?? run.since) : run.since))
const stageAt = (run, fallback) => TRACK[run.pos] ?? fallback

// D4: what a stopped Run's row says, from its stage, else its skill.
const personRow = (run, isUnderReview) => {
  const key = run.stage ?? run.skill
  if (key === 'merge') return { tone: 'you', stage: 'merge', action: isUnderReview ? 'needs your merge · review running' : 'needs your merge' }
  if (key === 'stop') return { tone: 'you', stage: stageAt(run, 'stop'), action: `needs your decision: ${shortReason(run.why)}` }
  if (key === 'resumable') return { tone: 'you', stage: 'triage', action: 'reply to read' }
  if (key === 'wait' && run.review) {
    return isUnderReview ? { tone: 'run', stage: 'merge', action: 'review running' } : { tone: 'you', stage: 'merge', action: 'needs a security review' }
  }
  if (key === 'wait') return { tone: 'other', stage: 'triage', action: 'waits for the requester' }
  if (key === 'grilling') return { tone: 'you', stage: 'grilling', action: 'needs your answers' }
  if (key === 'run') return { tone: 'you', stage: stageAt(run, ''), action: 'report to read' }
  return { tone: 'you', stage: key ?? '', action: 'needs your answer above' }
}

// One Run's row: { tone, issue, href, track, stage, action, round, time, links }.
function rowOf(run, { isWorking, now, base, hasGoal, agents }, isCur) {
  const issue = posInt(run.issue) ? run.issue : null
  let row
  if (run.done && !run.failed) row = { tone: 'done', stage: 'merge' }
  else if (hasAgent(agents, issue, 'verify')) row = { tone: 'run', stage: 'verify', time: since(run, now, false), pos: POS.verify }
  else if (run.failed) row = { tone: 'unknown', stage: stageAt(run, ''), action: 'stage check failed' }
  else if (run.carried) row = { tone: 'run', stage: 'running', time: since(run, now, false) }
  else if (isCur && run.running && isWorking) {
    // With no skill started for it yet, a Run shows its Issue's stage.
    row = { tone: 'run', stage: run.skill ?? run.stage ?? '', time: since(run, now, false) }
  } else if (hasGoal && isHeld(run)) row = { tone: 'you', stage: 'held', action: 'needs your answers', time: since(run, now, true), pos: POS.grilling }
  else {
    const own = personRow(run, hasAgent(agents, issue, 'review'))
    row = { ...own, time: since(run, now, own.tone !== 'run') }
  }
  const { pos = run.pos, ...shown } = row
  return {
    ...shown,
    issue,
    href: base && issue ? `${base}/issues/${issue}` : null,
    track: track(pos),
    round: !run.done && Number.isInteger(run.round) ? `r${run.round}` : '',
    links: linksOf(run, base),
  }
}

// A goal's bar: one cell per child, ■ for each done (#241 D3).
export function bar(done, total) {
  if (!posInt(total)) return ''
  const d = Math.min(total, Math.max(0, Number.isInteger(done) ? done : 0))
  return '■'.repeat(d) + '□'.repeat(total - d)
}

// The goal's row: its stage cell reads `goal N/M`, its track the bar of its children.
// On the person's turn it says the merge, else the first child waiting for them. While only a
// verifier or the awaited review of a child runs, it is Claude's turn (#433).
function goalRow(g, children, { isWorking, now, base, agents }) {
  const { done, total } = g
  const issue = posInt(g.issue) ? g.issue : null
  const row = { stage: total > 0 ? `goal ${done}/${total}` : 'goal' }
  if (g.merge) Object.assign(row, { tone: 'you', action: 'needs your merges', time: since(g, now, true) })
  else if (g.running && isWorking) Object.assign(row, { tone: 'run', time: since(g, now, false) })
  else {
    const c = children.find((r) => r.tone === 'you')
    if (!c && children.some((r) => r.tone === 'run' && ['verify', 'review'].some((k) => hasAgent(agents, r.issue, k)))) Object.assign(row, { tone: 'run', time: since(g, now, false) })
    else Object.assign(row, { tone: 'you', action: c?.action ?? 'needs your answer above', time: since(g, now, true) })
  }
  return { ...row, issue, href: base && issue ? `${base}/issues/${issue}` : null, track: bar(done, total), round: '', links: linksOf({}, base) }
}

// The rows to show, the current Issue first and the others oldest first, before layout; null
// when there is nothing to show.
export function rows(state, opts) {
  try {
    const o = isObj(opts) ? opts : {}
    const cur = isObj(state) && isObj(state.cur) ? state.cur : null
    const waiting = isObj(state) && Array.isArray(state.waiting) ? state.waiting.filter(isObj) : []
    const runs = cur ? [cur, ...waiting] : waiting
    const goal = isObj(state) && isObj(state.goal) && !state.goal.hidden ? state.goal : null
    if (!runs.length && !goal) return null
    const ctx = { isWorking: o.isWorking === true, now: Number.isFinite(o.now) ? o.now : 0, base: repoBase(o.repo), hasGoal: goal !== null, agents: Array.isArray(state.agents) ? state.agents.filter(isObj) : [] }
    const out = runs.map((r) => rowOf(r, ctx, r === cur))
    return goal ? [goalRow(goal, out, ctx), ...out.map((r) => ({ ...r, child: true }))] : out
  } catch {
    return null
  }
}

// A cell's text in a column.
const cellText = (r, col) => {
  if (col === 'symbol') return SYMBOL[r.tone] ?? ''
  if (col === 'number') return (r.branch ?? '') + (r.issue ? `#${r.issue}` : '')
  if (LINK_COLUMNS.includes(col)) return r.links[col]?.label ?? ''
  return clean(r[col] ?? '')
}

// A row's links as layout keeps them: each one with an address, its label cleaned.
const cleanLinks = (links) => Object.fromEntries(LINK_COLUMNS.map((c) => {
  const l = isObj(links) ? links[c] : null
  return [c, isObj(l) && typeof l.href === 'string' && l.href ? { label: clean(l.label), href: l.href } : null]
}))

// D17: fixed columns, each as wide as its widest cell (time fixed); whole columns drop in
// DROP's order until the rows fit `columns`. A column no row fills takes no room.
export function layout(rs, columns) {
  try {
    if (!Array.isArray(rs) || !rs.length) return null
    const list = rs.filter(isObj).map((r) => ({ ...r, links: cleanLinks(r.links) }))
    const shown = list.slice(0, list.length > MAX_ROWS ? MAX_ROWS : list.length)
    // #241 D2: a goal's children read as a tree; the last one shown closes it.
    const last = shown.findLastIndex((r) => r.child)
    shown.forEach((r, i) => { if (r.child) r.branch = i === last ? '└ ' : '├ ' })
    const more = list.length - shown.length
    const max = typeof columns === 'number' && !Number.isNaN(columns) ? columns : Infinity
    const dropped = new Set()
    const widths = () => Object.fromEntries(COLUMNS.map((c) => {
      if (dropped.has(c)) return [c, 0]
      const w = Math.max(0, ...shown.map((r) => width(cellText(r, c))))
      return [c, c === 'time' && w ? TIME_WIDTH : w]
    }))
    const total = (w) => {
      const used = COLUMNS.filter((c) => w[c] > 0)
      return used.reduce((n, c) => n + w[c], 0) + GAP * Math.max(0, used.length - 1)
    }
    for (const c of DROP) {
      if (total(widths()) <= max) break
      dropped.add(c)
    }
    const w = widths()
    const cols = COLUMNS.filter((c) => w[c] > 0)
    return {
      columns: cols.map((c) => ({ name: c, width: w[c] })),
      rows: shown.map((r) => ({
        tone: r.tone,
        cells: cols.map((c) => {
          const cell = { col: c, text: cellText(r, c), width: w[c] }
          if (c === 'number' && r.href) cell.href = r.href
          if (c === 'number' && r.branch) cell.branch = r.branch
          if (LINK_COLUMNS.includes(c) && r.links[c]) cell.href = r.links[c].href
          return cell
        }),
      })),
      more: more > 0 ? `+${more} more` : null,
    }
  } catch {
    return null
  }
}

export function render(state, opts) {
  try {
    const o = isObj(opts) ? opts : {}
    return layout(rows(state, o), o.columns)
  } catch {
    return null
  }
}

// The laid-out band as lines of text: cells padded to their column, GAP spaces between.
export function lines(laid) {
  try {
    if (!isObj(laid) || !Array.isArray(laid.rows)) return []
    const pad = (c, last) => (last ? c.text : c.text + ' '.repeat(Math.max(0, c.width - width(c.text))))
    const out = laid.rows.map((r) => r.cells.map((c, i) => pad(c, i === r.cells.length - 1)).join(' '.repeat(GAP)).trimEnd())
    return laid.more ? [...out, laid.more] : out
  } catch {
    return []
  }
}

export function elapsed(ms) {
  const n = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0
  const m = Math.floor(n / 60_000)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60), r = m % 60
  return r ? `${h}h${r}m` : `${h}h`
}

export function clean(s) {
  try {
    return String(s).replace(INVISIBLE, '')
  } catch {
    return ''
  }
}

export function signature(state, now, repo) {
  try {
    if (!rows(state, {})) return ''
    const at = (isWorking) => render(state, { isWorking, now, columns: Infinity, repo })
    return JSON.stringify([at(true), at(false)])
  } catch {
    return ''
  }
}
