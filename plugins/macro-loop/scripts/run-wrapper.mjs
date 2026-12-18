// The script that starts one Issue's run (#413): it names the run after the Issue, since a saved
// workflow's name is a literal, and calls the saved workflow. execute.mjs prints it, and
// verifier-repo.mjs refuses any other script that calls that workflow (ADR-0020).
export const WORKFLOW = 'macro-loop:execute-run'

const MAX_SLUG = 40
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

// A title is untrusted text, so only a-z, 0-9 and - of it reach the script and the branch name.
export function slugOf(title) {
  const slug = String(title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, MAX_SLUG + 1)
  const whole = slug.length > MAX_SLUG && slug.includes('-') ? slug.slice(0, slug.lastIndexOf('-')) : slug.slice(0, MAX_SLUG)
  return whole.replace(/^-|-$/g, '') || 'issue'
}

// The completion notification shows the description, not the name, so both carry the Issue.
export const wrapper = (number, slug) => `export const meta = {
  name: '#${number} ${slug}',
  description: '#${number} ${slug}: implement, open-pr and verify',
}
return await workflow('${WORKFLOW}', args)`

// A workflow() call whose name is not one plain string: escaped, joined, or held in a variable.
// A call with no argument (as in prose) or with `{ scriptPath }` names no saved workflow.
const UNREADABLE_NAME = /\bworkflow\((?!\s*(?:(?:'[^'\\\n]*'|"[^"\\\n]*"|`[^`\\$]*`)\s*[,)]|[{)]))/

// Whether `script` calls that workflow, or may: a name that cannot be read counts (ADR-0016).
// It catches a wrapper that was changed, not a call hidden on purpose.
export const mayCallRun = (script) => script.includes(WORKFLOW) || UNREADABLE_NAME.test(script)

// Whether `script` is the wrapper for the one Issue in `issues`.
export function isWrapper(script, issues) {
  if (!Array.isArray(issues) || issues.length !== 1) return false
  const { number, slug } = issues[0] ?? {}
  return Number.isInteger(number) && SLUG.test(slug ?? '') && script === wrapper(number, slug)
}
