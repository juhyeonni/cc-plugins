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
