import { reviewKey } from '../decisions'
import { findingText } from '../gate/model'
import { slug } from '../view/inbox'
import { PANE, TREE, type TestEngine } from './fixtures'
import { runWork } from './session-kit'

/** A mounted Needs you tab. */
export type InboxUi = Awaited<ReturnType<typeof openInbox>>

/** Asks a question through the tool; what the tool answers. */
export async function ask($: TestEngine, question: string, extra: Record<string, unknown> = {}) {
  return $.tool.call({ tool: 'mcp__workflow__ask_user', question, ...extra })
}

/** Closes a question through the tool; what the tool answers. */
export async function close($: TestEngine, id: string, extra: Record<string, unknown> = {}) {
  return $.tool.call({ tool: 'mcp__workflow__close_question', id, ...extra })
}

/** Every text drawn on the tab, one per line, with the Markdown of the open card as it was handed to the engine. */
export async function shownText(ui: InboxUi): Promise<string> {
  const texts = (await ui.findAll({ type: 'Text' })).map(text => text.text)
  const markdown = (await ui.findAll({ type: 'Markdown' })).map(drawn => drawn.props.text)

  return [...texts, ...markdown].join('\n')
}

export async function openInbox($: TestEngine) {
  await runWork($, 'inbox')

  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you' } })
}

/** The title of each item on the tab, in order. */
export async function titles(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).filter(button => button.key?.startsWith('open-')).map(button => String(button.props.label))
}

/** The headings of the tab's sections, in order, without their rules. */
export async function headings(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Text', text: /^(DECISIONS|QUESTIONS|NOTIFICATIONS) · / })).map(text => text.text.replace(/ ─+$/, ''))
}

/** Opens the card of the item keyed `key`. */
export async function openItem(ui: InboxUi, key: string) {
  await ui.press({ key: `open-${slug(key)}` })
}

/** Opens the item keyed `key` and presses its option at `index`. */
export async function pick(ui: InboxUi, key: string, index: number) {
  await openItem(ui, key)
  await ui.press({ key: `choice-${slug(key)}-${index}` })
}

/** Opens the item keyed `key` and types a free-text answer to it. */
export async function write(ui: InboxUi, key: string, text: string) {
  await openItem(ui, key)
  await ui.input({ key: `answer-${slug(key)}`, text })
}

/** The key of the Needs you item of a manual review line of the test worktree: its rule and file, then its whole one-line finding. */
export function manualKey(rule: string, file: string, text: string, line: number | null = null): string {
  return `m:${TREE}:${reviewKey(rule, file)}:${findingText({ rule, file, line, status: 'manual', text })}`
}
