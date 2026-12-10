import { expect, test } from 'claude-code/testing'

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
