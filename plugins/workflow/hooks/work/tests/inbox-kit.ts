import { slug } from '../view/inbox'
import { PANE, type TestEngine } from './fixtures'

/** A mounted Needs you tab. */
export type InboxUi = Awaited<ReturnType<typeof openInbox>>

export async function ask($: TestEngine, question: string, extra: Record<string, unknown> = {}) {
  await $.tool.call({ tool: 'mcp__workflow__ask_user', question, ...extra })
}

export async function openInbox($: TestEngine) {
  await $.command.run({
    command: 'work',
    args: 'inbox',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you' } })
}

/** The bold title line of each item on the tab, in order. */
export async function titles(ui: InboxUi): Promise<string[]> {
  const texts = await ui.findAll({ type: 'Text' })

  return texts.filter(text => text.props.bold === true && text.text.startsWith('  ')).map(text => text.text.trim())
}

/** Presses the shorthand at `index` of the item keyed `key`. */
export async function pick(ui: InboxUi, key: string, index: number) {
  await ui.press({ key: `short-${slug(key)}-${index}` })
}

/** Types a free-text answer to the item keyed `key`. */
export async function write(ui: InboxUi, key: string, text: string) {
  await ui.input({ key: `answer-${slug(key)}`, text })
}
