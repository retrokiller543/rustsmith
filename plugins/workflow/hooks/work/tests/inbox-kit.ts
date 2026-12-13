import { reviewKey } from '../decisions'
import { findingText } from '../gate/model'
import { slug } from '../view/inbox'
import { BRANCH, fakeHost, NO_FORGE, PANE, REQUEST, TREE, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { runWork, startSession, texts } from './session-kit'

/** A mounted Needs you tab. */
export type InboxUi = Awaited<ReturnType<typeof openInbox>>

/** The watch request of one pull request of the test worktree, as the lead writes it: what was done and what is held back. */
export function request(done: unknown[], pending: unknown[] = []): string {
  return JSON.stringify({ version: 1, pulls: [{ number: 12, branch: BRANCH, worktree: TREE }], handledThrough: 0, pending, done })
}

/** A host with that watch request. */
export function requestHost(done: unknown[], pending: unknown[] = []): Host {
  return { commands: NO_FORGE, files: { [REQUEST]: request(done, pending) } }
}

/** Asks a question through the tool; what the tool answers. */
export async function ask($: TestEngine, question: string, extra: Record<string, unknown> = {}) {
  return $.tool.call({ tool: 'mcp__workflow__ask_user', question, ...extra })
}

/** Closes a question through the tool; what the tool answers. */
export async function close($: TestEngine, id: string, extra: Record<string, unknown> = {}) {
  return $.tool.call({ tool: 'mcp__workflow__close_question', id, ...extra })
}

/** The Markdown drawn on the tab, in order, as it was handed to the engine. */
export async function markdown(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Markdown' })).map(drawn => String(drawn.props.text))
}

/** Every text drawn on the tab, one per line, with the Markdown of the open card as it was handed to the engine. */
export async function shownText(ui: InboxUi): Promise<string> {
  return [...(await texts(ui)), ...(await markdown(ui))].join('\n')
}

/** How a test draws the tab: how many columns the pane has, whether it has the keyboard, which pane it is when not the Needs you tab and what it is titled, its seat when not the dock, and where its window stands. */
export type InboxSize = { columns?: number; isFocused?: boolean; requestId?: string; title?: string; placement?: 'dock' | 'inline' | 'full'; scroll?: { offset: number; bodyRows: number } }

/** The Needs you tab, or the pane `requestId` names, as a pane `columns` wide, with the keyboard or without. */
export async function mountInbox($: TestEngine, { columns = 60, isFocused = false, requestId = 'workflow-inbox', title = 'Needs you', placement = 'dock', scroll = PANE.props.scroll }: InboxSize = {}) {
  return $.ui.mount({ ...PANE, requestId, props: { ...PANE.props, title, bodyColumns: columns, isFocused, placement, scroll } })
}

/** The Reader in a full seat of a wide terminal, with the keyboard, as a test draws it. */
export const FULL: InboxSize = { columns: 130, isFocused: true, requestId: 'workflow-reader', placement: 'full' }

/** The Reader, drawn as `FULL` unless told otherwise. */
export async function mountReader($: TestEngine, size: InboxSize = {}) {
  return mountInbox($, { ...FULL, ...size })
}

/** Moves the person's focus ring of a mounted pane, the Needs you tab unless told otherwise, onto an element. */
export async function moveRing($: TestEngine, element: string, requestId = 'workflow-inbox') {
  await $.ui.focus({ component: 'Pane', requestId, element, plugin: 'workflow', origin: { kind: 'person' } } as never)
}

/** Opens the Needs you tab with `/work inbox` and mounts it as `mountInbox` does. */
export async function openInbox($: TestEngine, size: InboxSize = {}) {
  await runWork($, 'inbox')

  return mountInbox($, size)
}

/** A session on `host` in which these questions are asked, one after the other, without a forge unless `host` is given; what the host kept. */
export async function asked($: TestEngine, on: TestOn, questions: readonly Asked[], host: Host = { commands: NO_FORGE }): Promise<Trace> {
  const trace = fakeHost(on, host)

  await startSession($)

  for (const [question, extra] of questions) await ask($, question, extra)

  return trace
}

/** A question to ask and what else the tool takes. */
export type Asked = readonly [question: string, extra?: Record<string, unknown>]

/** A session on `host` in which these questions are asked, one after the other, and the tab open on them; the host's trace and the tab. */
export async function askedTab($: TestEngine, on: TestOn, asks: readonly Asked[], { host = { commands: NO_FORGE }, ...size }: InboxSize & { host?: Host } = {}) {
  const trace = await asked($, on, asks, host)

  return { trace, ui: await openInbox($, size) }
}

/** The tab open on `count` questions, each offering `--tz` and `--zone`. */
export async function askedFlags($: TestEngine, on: TestOn, count: number, size: InboxSize = {}) {
  const asks = Array.from({ length: count }, (_, at): Asked => [`Name flag ${at + 1}?`, { options: ['--tz', '--zone'] }])

  return askedTab($, on, asks, size)
}

/** The element id and the title of each item on the tab, in order. */
export async function listed(ui: InboxUi): Promise<{ id: string; title: string }[]> {
  return (await ui.findAll({ type: 'Button' })).flatMap(({ key = '', props }) => (key.startsWith('open-') ? [{ id: key.slice('open-'.length), title: String(props.label) }] : []))
}

/** The title of each item on the tab, in order. */
export async function titles(ui: InboxUi): Promise<string[]> {
  return (await listed(ui)).map(item => item.title)
}

/** Opens the tab, closes it again and gives the titles it showed. */
export async function shownTitles($: TestEngine): Promise<string[]> {
  const ui = await openInbox($)
  const shown = await titles(ui)

  await ui.unmount()

  return shown
}

/** The element id and the border of each card on the tab, in order. */
export async function cards(ui: InboxUi): Promise<{ id: string; border: unknown }[]> {
  return (await ui.findAll({ type: 'Box' })).flatMap(({ key = '', props }) => (key.startsWith('card-') ? [{ id: key.slice('card-'.length), border: props.borderStyle }] : []))
}

/** The element id of the open card. */
export async function openCard(ui: InboxUi): Promise<string | undefined> {
  return (await cards(ui)).find(card => card.border === 'bold')?.id
}

/** The key of each text field on the tab, in order. */
export async function fields(ui: InboxUi): Promise<(string | undefined)[]> {
  return (await ui.findAll({ type: 'Input' })).map(input => input.key)
}

/** The buttons that have a hotkey, as `key: label`. */
export async function hotkeys(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).filter(button => button.props.hotkey !== undefined).map(button => `${button.props.hotkey}: ${button.props.label}`)
}

/** The key of each button that has a hotkey, without its label. */
export async function pressedKeys(ui: InboxUi): Promise<string[]> {
  return (await hotkeys(ui)).map(hotkey => hotkey.split(':')[0] ?? '')
}

/** A context long enough to be drawn in three parts. */
export const THREE_PARTS = 'It names the zone of a time.\n'.repeat(1500)

/** Which part of a long text the open card shows, as `part 1 of 3`; undefined when it shows the whole text. */
export async function shownPart(ui: InboxUi): Promise<string | undefined> {
  return (await ui.find({ type: 'Text', text: /^part \d of \d$/ }))?.text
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

/** Opens the tab, presses the option at `index` of the item keyed `key`, sends that answer and closes the tab. */
export async function sendPick($: TestEngine, key: string, index: number) {
  const ui = await openInbox($)

  await pick(ui, key, index)
  await ui.press({ key: 'send' })
  await ui.unmount()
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
