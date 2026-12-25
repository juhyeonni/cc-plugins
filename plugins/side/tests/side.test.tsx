import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { register } from '../hooks/register'
import type { Side } from '../types'

const PANE = {
  plugin: 'side',
  component: 'Pane',
  requestId: 'side',
  surface: 'terminal',
  props: {
    title: 'Side',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('threads keep their own history, and delete removes one', async ($, on) => {
  const prompts: string[] = []
  on('model.fork', (_, e) => {
    prompts.push(e.prompt)

    return {
      value: {
        isAnswered: true,
        text: `answer ${prompts.length}`,
        model: 'm',
        usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('ui.scroll', () => ({ value: {} }) as never)

  const ui = await $.ui.mount(PANE)
  const send = async (key: string, text: string) => {
    await ui.input({ key, text })
    for (let i = 0; i < 20; i++) await ui.find({ type: 'Text' })
  }

  await send('ask-1', 'first')
  await send('ask-1', 'second')
  expect(prompts[1]).toContain('Q: first\nA: answer 1')

  await ui.press({ key: 'new' })
  await send('ask-2', 'other')
  expect(prompts[2]).not.toContain('Q: first')

  await ui.press({ key: 'delete' })
  expect(await ui.find({ type: 'Text', text: /second/ })).toBeDefined()

  await ui.press({ key: 'new' })
  await ui.press({ key: 'clear' })
  expect(await ui.find({ type: 'Text', text: /Ask about this session/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /second/ })).toBeUndefined()
  await send('ask-4', 'fresh')
  expect(prompts[3]).not.toContain('Q: first')
  await ui.unmount()
})

test('a table wider than the pane is drawn as a list', async ($, on) => {
  const wide = `| 이름 | 긴 설명 |\n|---|---|\n| 항목 | ${'넓은 한글 설명 '.repeat(6)}\\| 끝 |`
  const narrow = '| a | b |\n|---|---|\n| 1 | 2 |'
  const fenced = '```\n' + wide + '\n```'
  on('model.fork', () => ({
    value: {
      isAnswered: true,
      text: [wide, narrow, fenced].join('\n\n'),
      model: 'm',
      usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  }))
  on('ui.scroll', () => ({ value: {} }) as never)

  const ui = await $.ui.mount(PANE)
  await ui.input({ key: 'ask-1', text: 'table' })
  for (let i = 0; i < 20; i++) await ui.find({ type: 'Text' })

  const drawn = (text: string) => ui.find({ type: 'Markdown', text: new RegExp(text) })
  expect(await drawn('- 항목\\n  - 긴 설명: 넓은')).toBeDefined()
  expect(await drawn('\\| a \\| b \\|\\n\\|---\\|---\\|')).toBeDefined()
  expect(await drawn('```\\n\\| 이름 \\|')).toBeDefined()
  await ui.unmount()
})

const reply = (text: string) => ({
  value: {
    isAnswered: true,
    text,
    model: 'm',
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  },
})

const setup = async ($: Engine, on: On, draft = '') => {
  const main = { draft, isRefusing: false, submitted: 0 }
  const forks: ((e: { prompt: string }) => unknown)[] = []
  on('model.fork', (_, e) => forks.shift()!(e) as never)
  on('ui.scroll', () => ({ value: {} }) as never)
  on('prompt.read', () => ({ value: { text: main.draft, cursor: main.draft.length } }) as never)
  on('prompt.fill', (_, e) => {
    if (main.isRefusing) return { isFilled: false, text: main.draft, cursor: 0 } as never
    main.draft = e.mode === 'append' ? main.draft + e.text : e.text

    return { isFilled: true, text: main.draft, cursor: main.draft.length } as never
  })
  on('prompt.submit', () => {
    main.submitted++

    return {} as never
  })

  const ui = await $.ui.mount(PANE)
  const settle = async () => {
    for (let i = 0; i < 20; i++) await ui.find({ type: 'Text' })
  }
  const ask = async (text: string, fork: (e: { prompt: string }) => unknown) => {
    forks.push(fork)
    await ui.input({ key: 'ask-1', text })
    await settle()
  }

  return { main, ui, ask, settle }
}

test('send puts the last exchange in the main prompt, quoted, and submits nothing', async ($, on) => {
  const { main, ui, ask } = await setup($, on)
  await ask('first', () => reply('old'))
  await ask('second', () => reply('line one\n\nline two'))
  await ui.press({ key: 'send' })

  expect(main.draft).toBe('From a side conversation:\n> Q: second\n> A:\n>\n> line one\n>\n> line two\n\n')
  expect(main.submitted).toBe(0)
  await ui.unmount()
})

test('send skips a pending question and a failed one', async ($, on) => {
  const { main, ui, ask, settle } = await setup($, on)
  await ask('kept', () => reply('real answer'))
  await ask('failed', () => ({ value: { isAnswered: false, reason: 'aborted' } }))

  let finish = (_: unknown) => {}
  const pending = ask('pending', () => new Promise(resolve => (finish = resolve)))
  await settle()
  expect(await ui.find({ type: 'Text', text: /Thinking/ })).toBeDefined()
  await ui.press({ key: 'send' })
  expect(main.draft).toBe('From a side conversation:\n> Q: kept\n> A:\n>\n> real answer\n\n')

  finish(reply('late'))
  await pending
  await ui.unmount()
})

test('send keeps the draft in the main prompt and starts on a new line', async ($, on) => {
  const { main, ui, ask } = await setup($, on, 'half a thought')
  await ask('q', () => reply('a'))
  await ui.press({ key: 'send' })

  expect(main.draft).toBe('half a thought\nFrom a side conversation:\n> Q: q\n> A:\n>\n> a\n\n')
  await ui.unmount()
})

test('send passes a wide table as the original Markdown', async ($, on) => {
  const row = `| item | ${'long text '.repeat(10)}|`
  const { main, ui, ask } = await setup($, on)
  await ask('table', () => reply(`| a | b |\n|---|---|\n${row}`))
  expect(await ui.find({ type: 'Markdown', text: /- item/ })).toBeDefined()
  await ui.press({ key: 'send' })

  expect(main.draft).toContain(`\n>\n> | a | b |\n> |---|---|\n> ${row}\n`)
  await ui.unmount()
})

test('the send button is drawn under the last real answer only', async ($, on) => {
  const { ui, ask } = await setup($, on)
  expect(await ui.find({ key: 'send' })).toBeUndefined()
  await ask('failed', () => ({ value: { isAnswered: false, reason: 'nothing-to-fork' } }))
  expect(await ui.find({ key: 'send' })).toBeUndefined()

  await ask('one', () => reply('answer one'))
  await ask('two', () => reply('answer two'))
  expect(await ui.findAll({ key: 'send' })).toHaveLength(1)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn.indexOf('send to main (ctrl+x s)')).toBeGreaterThan(drawn.indexOf('answer two'))
  await ui.unmount()
})

// The focus ring goes by position: a button that appears ahead of the input takes the focus from it.
test('the input stays the first element in the focus order when the button appears', async ($, on) => {
  const { ui, ask } = await setup($, on)
  await ask('q', () => reply('a'))
  const drawn = JSON.stringify(await ui.drawn())
  expect(await ui.find({ key: 'send' })).toBeDefined()
  expect(drawn.indexOf('Ask a side question')).toBeLessThan(drawn.indexOf('send to main (ctrl+x s)'))
  await ui.unmount()
})

test('after a send a message replaces the button until the next answer', async ($, on) => {
  const { ui, ask } = await setup($, on)
  await ask('one', () => reply('answer one'))
  await ui.press({ key: 'send' })
  expect(await ui.find({ key: 'send' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Added to the main prompt.' })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /answer one/ })).toBeDefined()

  let prompt = ''
  await ask('two', e => {
    prompt = e.prompt

    return reply('answer two')
  })
  expect(prompt).toContain('Q: one\nA: answer one')
  expect(await ui.find({ key: 'send' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Added to the main prompt/ })).toBeUndefined()
  await ui.unmount()
})

test('a refused send says why and keeps the button', async ($, on) => {
  const { main, ui, ask } = await setup($, on)
  await ask('q', () => reply('a'))
  main.isRefusing = true
  await ui.press({ key: 'send' })
  expect(await ui.find({ type: 'Text', text: /Not sent: the prompt refused the text/ })).toBeDefined()
  expect(await ui.find({ key: 'send' })).toBeDefined()

  main.isRefusing = false
  await ui.press({ key: 'send' })
  expect(main.draft).toContain('> A:\n>\n> a')
  expect(await ui.find({ type: 'Text', text: /Not sent/ })).toBeUndefined()
  await ui.unmount()
})

// The test engine cannot raise ui.key, so this runs the registered hook against a stand-in engine.
test('the chord sends from the pane, shows the result, and never reaches the input', async () => {
  const hooks: unknown[][] = []
  register(((...args: unknown[]) => hooks.push(args)) as never, {} as never)
  const [, matcher, hook] = hooks.find(([event]) => event === 'ui.key') as [string, unknown, Function]
  expect(matcher).toEqual({ component: 'Pane', requestId: 'side', key: 'ctrl+x s' })

  let side: Side = {
    threads: [{ id: 1, draft: 'typing', exchanges: [{ id: 1, question: 'q', answer: 'a' }] }],
    active: 1,
    lastId: 1,
  }
  let version = 1
  let draft = ''
  const scrolls: unknown[] = []
  const engine = {
    state: {
      get: async () => ({ value: { shape: 'box-1', value: side }, version }),
      set: async (_: unknown, stored: { value: Side }) => {
        side = stored.value

        return { isSet: true, version: ++version }
      },
    },
    prompt: {
      read: async () => ({ text: draft, cursor: 0 }),
      fill: async (e: { text: string }) => {
        draft += e.text

        return { isFilled: true, text: draft, cursor: 0 }
      },
    },
    ui: { scroll: async (e: unknown) => scrolls.push(e) },
  }
  let passedOn = false
  const result = hook(engine, matcher, () => (passedOn = true))
  for (let i = 0; i < 100; i++) await Promise.resolve()

  expect(result).toEqual({})
  expect(passedOn).toBe(false)
  expect(draft).toBe('From a side conversation:\n> Q: q\n> A:\n>\n> a\n\n')
  expect(side.threads[0]).toMatchObject({ draft: 'typing', sent: { exchangeId: 1 } })
  expect(scrolls).toEqual([{ to: 'end', in: 'side' }])
})
