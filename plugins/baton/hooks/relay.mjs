// /baton:relay: the skill writes the handoff; once its turn is over, this clears the conversation
// and runs /baton:pickup with that file. Anything unexpected leaves the conversation as it is.
const RELAY = 'baton:relay'

let relay = null

async function listHandoffs($) {
  const { exitCode, stdout } = await $.process.run(['node', `${$.plugin.root}/scripts/handoff-dir.mjs`, '--list'])
  if (exitCode !== 0) throw new Error('handoff-dir.mjs failed')
  return stdout.split('\n').filter(Boolean).map((line) => line.split('\t')[0])
}

// The answer names the file, so one written meanwhile by another session is not taken for ours.
async function findHandoff($, { before }, answer) {
  if (!before) return undefined
  try {
    const files = await listHandoffs($)
    return files.find((file) => !before.has(file) && answer.includes(file.split(/[\\/]/).at(-1)))
  } catch {
    return undefined
  }
}

function blocker(mine, reason, file) {
  if (reason === 'aborted') return 'the relay was stopped'
  if (reason !== 'answer') return 'the relay turn failed'
  if (!file) return 'no new handoff file was found'
  if (mine.interrupted) return 'another prompt came in'
  return undefined
}

async function finish($, mine, { reason, answer }, canClear) {
  const file = await findHandoff($, mine, answer)
  const why = blocker(mine, reason, file)
  if (relay === mine) relay = null
  const args = mine.pop ? `${file} pop` : file
  const byHand = `Type /clear, then /baton:pickup ${args}`
  if (why) {
    $.ui.log(`Relay did not clear the conversation: ${why}.${file ? ` The handoff is saved. ${byHand}` : ''}`)
    return
  }
  try {
    if (!canClear) throw new Error('not a terminal')
    const { skip } = await $.session.load({ messages: [] })
    if (skip) throw new Error(skip)
  } catch {
    $.ui.log(`Relay could not clear the conversation here. The handoff is saved. ${byHand}`)
    return
  }
  try {
    await $.command.run({ command: 'baton:pickup', args })
  } catch {
    $.ui.log(`Relay cleared the conversation but could not start the pickup. Type /baton:pickup ${args}`)
  }
}

// Called from the mod's own turn.complete hook: a module may hook an event once without a matcher.
export async function endRelay($, e) {
  if (!relay || relay.turnId !== e.turnId) return
  const mine = relay
  // Only a terminal session can be cleared, and a headless one exits before a timer runs.
  if (!(await $.session.surfaces()).includes('terminal')) return finish($, mine, e, false)
  // A conversation cannot be swapped inside the turn that asks for it.
  $.clock.after(0, () => finish($, mine, e, true))
}

export function registerRelay(on) {
  on('command.run', { command: RELAY }, async ($, e, next) => {
    if (relay) relay.interrupted = true
    const mine = { pop: /^\s*pop(\s|$)/.test(e.args), before: null, turnId: null, interrupted: false }
    try {
      mine.before = new Set(await listHandoffs($))
    } catch {}
    relay = mine
    return next(e)
  })

  on('prompt.submit', ($, e, next) => {
    const isOwn = e.command?.name === RELAY && relay?.turnId === null
    if (relay && !isOwn) relay.interrupted = true
    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (relay && !e.agentId) {
      if (relay.turnId === null) relay.turnId = e.turnId
      else if (relay.turnId !== e.turnId) relay.interrupted = true
    }
    return next(e)
  })
}
