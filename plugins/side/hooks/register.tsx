import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Exchange, Side, Thread } from '../types'
import { fitTables } from './tables'

const PANE = 'side'
const HISTORY = 12
const SEND_KEY = 'ctrl+x s'
const EMPTY: Side = { threads: [{ id: 1, draft: '', exchanges: [] }], active: 1, lastId: 1 }

const box = atom({ plugin: 'side', key: 'box' } as const, EMPTY, { shape: 'box-1' })

const nextId = (side: Side) => side.lastId + 1

const addThread = (side: Side): Side => {
  const id = nextId(side)

  return {
    threads: [...side.threads, { id, draft: '', exchanges: [] }],
    active: id,
    lastId: id,
  }
}

const removeThread = (side: Side, id: number): Side => {
  const threads = side.threads.filter(t => t.id !== id)
  if (threads.length === 0) return addThread({ ...side, threads })
  const active = side.active === id ? threads[threads.length - 1]!.id : side.active

  return { ...side, threads, active }
}

const clearThreads = (side: Side): Side => addThread({ ...side, threads: [] })

const editThread = (side: Side, id: number, edit: (t: Thread) => Thread): Side => ({
  ...side,
  threads: side.threads.map(t => (t.id === id ? edit(t) : t)),
})

const buildPrompt = (thread: Thread, question: string) => {
  const history = thread.exchanges
    .filter(x => x.answer !== undefined)
    .slice(-HISTORY)
    .map(x => `Q: ${x.question}\nA: ${x.answer}`)
    .join('\n\n')

  return [
    'This is a side question about the session above. It is kept out of the main conversation.',
    'You have no tools. Answer directly and briefly, in the language of the question.',
    history && `Earlier exchanges in this side conversation:\n\n${history}`,
    `Question:\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

const toEnd = async ($: EngineInterface) => {
  await $.ui.scroll({ to: 'end', in: PANE }).catch(() => {})
}

const answer = async ($: EngineInterface, prompt: string): Promise<Pick<Exchange, 'answer' | 'isFailed'>> => {
  try {
    const reply = await $.model.fork({ prompt })
    if (reply.isAnswered) return { answer: reply.text }
    if (reply.reason === 'nothing-to-fork') return { answer: 'Nothing to fork yet. Run one main turn first.', isFailed: true }

    return { answer: `No answer: ${reply.reason}`, isFailed: true }
  } catch (error) {
    return { answer: `No answer: ${String(error)}`, isFailed: true }
  }
}

const ask = async ($: EngineInterface, threadId: number, text: string) => {
  const question = text.trim()
  const thread = (await read($, box)).threads.find(t => t.id === threadId)
  if (!question || !thread) return

  const id = Date.now()
  await update($, box, side =>
    editThread(side, threadId, t => ({
      ...t,
      draft: '',
      exchanges: [...t.exchanges, { id, question }],
    })),
  )
  await toEnd($)
  const reply = await answer($, buildPrompt(thread, question))
  await update($, box, side =>
    editThread(side, threadId, t => ({
      ...t,
      exchanges: t.exchanges.map(x => (x.id === id ? { ...x, ...reply } : x)),
    })),
  )
  await toEnd($)
}

const lastAnswered = (thread: Thread) => thread.exchanges.filter(x => x.answer !== undefined && !x.isFailed).at(-1)

const isSent = (thread: Thread, exchange: Exchange) =>
  thread.sent?.exchangeId === exchange.id && thread.sent.error === undefined

const quote = ({ question, answer }: Exchange) =>
  ['From a side conversation:', ...`Q: ${question}\nA:\n\n${answer}`.split('\n').map(line => `> ${line}`.trimEnd()), '', ''].join('\n')

const REFUSALS = {
  no_composer: 'this session has no prompt box',
  dialog: 'a dialog is open',
  unanswered: 'the app did not answer, so check the prompt first',
}

const fillPrompt = async ($: EngineInterface, text: string) => {
  try {
    const { text: draft } = await $.prompt.read()
    const separator = draft === '' || draft.endsWith('\n') ? '' : '\n'
    const filled = await $.prompt.fill({ text: separator + text, mode: 'append' })
    if (filled.isFilled) return undefined

    return filled.refusal ? REFUSALS[filled.refusal] : 'the prompt refused the text'
  } catch (error) {
    return String(error)
  }
}

const sendToMain = async ($: EngineInterface) => {
  const side = await read($, box)
  const thread = side.threads.find(t => t.id === side.active)
  const exchange = thread && lastAnswered(thread)
  if (!exchange || isSent(thread, exchange)) return

  const error = await fillPrompt($, quote(exchange))
  await update($, box, s => editThread(s, thread.id, t => ({ ...t, sent: { exchangeId: exchange.id, error } })))
  await toEnd($)
}

const title = (thread: Thread) => {
  const first = thread.exchanges[0]?.question ?? 'empty'

  return first.length > 14 ? `${first.slice(0, 13)}…` : first
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'side',
      description: 'Open side conversations in a pane',
      argumentHint: '[question]',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'side' }, async ($, e) => {
    const opened = await $.ui.open({ id: PANE, title: 'Side', focus: true })
    const question = e.args.trim()
    if (question) {
      const side = await read($, box)
      const current = side.threads.find(t => t.id === side.active)
      if (current && current.exchanges.length > 0) await update($, box, addThread)
      void ask($, (await read($, box)).active, question)
    }

    return { text: opened.isPlaced ? 'Side pane opened.' : 'Side pane could not be placed.' }
  })

  // Return before the send: an unanswered key goes on to the input after 50 ms.
  on('ui.key', { component: 'Pane', requestId: PANE, key: SEND_KEY }, ($) => {
    void sendToMain($)

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Input, Button, Markdown } = $.ui.resolve(e)
    const side = await read($, box)
    const thread = side.threads.find(t => t.id === side.active) ?? side.threads[0]!
    const sendable = lastAnswered(thread)
    const sendError = thread.sent?.exchangeId === sendable?.id ? thread.sent?.error : undefined

    // The focus ring goes by position, so a button drawn ahead of the input would take the focus from it.
    return (
      <Box flexDirection="column-reverse">
        <Input
          key={`ask-${thread.id}`}
          placeholder="Ask a side question"
          submitLabel="send"
          autoFocus
          value={thread.draft}
          onInput={value => void update($, box, s => editThread(s, thread.id, t => ({ ...t, draft: value })))}
          onSubmit={value => void ask($, thread.id, value)}
        />
        <Box flexDirection="column" overflowY="scroll">
          {thread.exchanges.length === 0 && (
            <Text dimColor>Ask about this session. It joins the main conversation only when you send it.</Text>
          )}
          {thread.exchanges.map(x => (
            <Box key={`x-${x.id}`} flexDirection="column" marginTop={1}>
              <Text color="claude" bold>
                ❯ {x.question}
              </Text>
              {x.answer === undefined ? <Text dimColor>Thinking…</Text> : <Markdown text={fitTables(x.answer, e.props.bodyColumns)} />}
              {x.id === sendable?.id && (
                <Box flexDirection="column">
                  {sendError !== undefined && <Text color="error">{`Not sent: ${sendError}.`}</Text>}
                  {isSent(thread, x) ? (
                    <Text dimColor>Added to the main prompt.</Text>
                  ) : (
                    <Button key="send" plain onPress={() => sendToMain($)}>
                      {`send to main (${SEND_KEY})`}
                    </Button>
                  )}
                </Box>
              )}
            </Box>
          ))}
        </Box>
        <Box flexDirection="row" columnGap={3}>
          <Box flexDirection="row" flexWrap="wrap" columnGap={3} flexGrow={1} flexShrink={1}>
            {side.threads.map((t, i) =>
              t.id === thread.id ? (
                <Box key={`active-${t.id}`} flexDirection="row" columnGap={1}>
                  <Text color="claude">[</Text>
                  <Button key={`tab-${t.id}`} plain onPress={() => {}}>
                    <Text color="claude" bold>
                      {title(t)}
                    </Text>
                  </Button>
                  <Button key="delete" plain onPress={() => void update($, box, s => removeThread(s, t.id))}>
                    {' × '}
                  </Button>
                  <Text color="claude">]</Text>
                </Box>
              ) : (
                <Button
                  key={`tab-${t.id}`}
                  plain
                  hotkey={i < 9 ? String(i + 1) : undefined}
                  onPress={() => void update($, box, s => ({ ...s, active: t.id }))}
                >
                  {title(t)}
                </Button>
              ),
            )}
            <Button key="new" plain onPress={() => void update($, box, addThread)}>
              {'  +  '}
            </Button>
          </Box>
          <Button key="clear" plain onPress={() => void update($, box, clearThreads)}>
            clear
          </Button>
        </Box>
      </Box>
    )
  })
}
