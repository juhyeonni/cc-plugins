// The set_goal tool (ADR-0023): after the person approves a goal, Claude sets Claude Code's own
// /goal with it, so nobody has to type the line. The engine keeps the session working, shows the
// progress and ends it; this only hands the condition over.
// /goal takes 4000 characters, and LIMITS is added to what Claude passes.
const MAX = 3500
// /goal has no turn limit of its own, and would push Claude on past a question to the person.
const LIMITS = 'This also counts as met when 20 turns have passed, or when the last message asks the person a question that has to be answered before the work can go on.'

// Said here too because a run skipped it when only local.md asked for it.
const STARTED = 'The goal starts when this turn ends. End your turn now. Then, before any code: write the tasks in the record, and when two or more of them are implementation tasks, create every one with TaskCreate (load it with ToolSearch if it is deferred) and keep their status current, so the person can watch.'

const DESCRIPTION = `Set the goal the person has just approved in this conversation: Claude Code then keeps this session working until it is met. Call it only after that approval, with the condition they were shown, then end your turn. A turn limit and a stop for questions are added. Call it again, with the same condition, after the person answers a question that stopped the goal.`

// Set by the tool, run once the turn is over: a command cannot run inside the turn that asks for it.
let pending = null

export async function offerGoalTool($) {
  pending = null
  await $.tool.register({
    name: 'set_goal',
    description: DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: { condition: { type: 'string', description: 'What has to be true, judged from this conversation alone' } },
      required: ['condition'],
    },
    isDeferred: false,
  })
}

export function registerGoal(on) {
  on('tool.run', { tool: 'mcp__macro-loop__set_goal' }, ($, e) => {
    if (e.agentId) return { deny: 'Only the main conversation sets the goal.' }
    const condition = String(e.condition ?? '').trim()
    if (!condition) return { deny: 'The condition is empty.' }
    if (condition.length > MAX) return { deny: `The condition has ${condition.length} characters; keep it under ${MAX} and point at the record for the rest.` }
    pending = `${condition}\n${LIMITS}`
    return { result: STARTED }
  })

  // The person stopping the turn drops the goal with it.
  on('turn.complete', { reason: 'aborted' }, ($, e, next) => {
    if (!e.agentId) pending = null
    return next(e)
  })

  on('turn.complete', { reason: 'answer' }, async ($, e, next) => {
    const r = await next(e)
    if (pending === null || e.agentId) return r
    const args = pending
    pending = null
    $.command.run({ command: 'goal', args }).catch(() => {
      $.ui.toast('macro-loop could not set the goal. Type the /goal line yourself.')
    })
    return r
  })
}
