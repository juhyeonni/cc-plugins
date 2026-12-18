// The script that starts one Issue's run (#413): it names the run after the Issue, since a saved
// workflow's name is a literal, and calls the saved workflow. execute.mjs prints it, and
// verifier-repo.mjs refuses any other script given a run's args (ADR-0020).
export const WORKFLOW = 'macro-loop:execute-run'

const MAX_SLUG = 40
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

// A title is untrusted text, so only a-z, 0-9 and - of it reach the script and the branch name.
export function slugOf(title) {
  const slug = String(title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, MAX_SLUG + 1)
  const whole = slug.length > MAX_SLUG && slug.includes('-') ? slug.slice(0, slug.lastIndexOf('-')) : slug.slice(0, MAX_SLUG)
  return whole.replace(/-$/, '') || 'issue'
}

// The completion notification shows the description, not the name, so both carry the Issue.
export const wrapper = (number, slug) => `export const meta = {
  name: '#${number} ${slug}',
  description: '#${number} ${slug}: implement, open-pr and verify',
}
return await workflow('${WORKFLOW}', args)`

// Whether `args` are what execute-run works from. A script's text cannot tell which workflow it
// calls, so the hook goes by these: a call that has them is a run.
export const isRunArgs = (args) => typeof args?.pluginRoot === 'string' && Array.isArray(args.issues)

// Whether `script` is the wrapper for the one Issue in `issues`.
export function isWrapper(script, issues) {
  if (!Array.isArray(issues) || issues.length !== 1) return false
  const { number, slug } = issues[0] ?? {}
  return Number.isInteger(number) && SLUG.test(slug ?? '') && script === wrapper(number, slug)
}
