// Pins a status line once the context window is mostly full, so a handoff gets written
// before /clear or /compact. Only observes: next(e) settles first and its result is returned.
export const WARN_PERCENT = 70

export function hint(percent) {
  return `Context ${percent}% full. Run /baton:handoff to save the state before you /clear or /compact.`
}

let told = false

export const register = (on) => {
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId) return r
    try {
      const { percent } = (await $.session.usage()).context
      if (percent === undefined || percent < WARN_PERCENT) {
        told = false
        $.ui.status(undefined)
        return r
      }
      $.ui.status(hint(Math.round(percent)))
      if (!told) {
        told = true
        $.ui.toast(hint(Math.round(percent)))
      }
    } catch {}
    return r
  })
}
