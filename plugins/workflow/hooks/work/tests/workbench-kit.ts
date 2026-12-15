import { recordsDir } from '../record-files'
import type { TestEngine, TestOn } from './fixtures'
import { ask, type InboxUi, mountInbox } from './inbox-kit'
import { BOTTOM, FOLDER } from './items-kit'
import { gate, registeredPlan, UPPER_FOLDER } from './registered-kit'
import { HEAD, GATE, REVIEW } from './review-kit'
import { runWork } from './session-kit'
import { cellsOf } from '../view/cells'
import { startWork } from './work-tab-kit'

/** The most characters the engine takes of what a pane draws. */
export const LIMIT = 100_000

/** A mounted Workbench. */
export type WorkbenchUi = InboxUi

/** How a test draws the Workbench: how many columns the pane has, and whether it has the keyboard. */
export type WorkbenchSize = { columns?: number; isFocused?: boolean }

/** The review of the bottom branch of the registered plan: a failed finding, a manual one and a passed rule. */
const REVIEWED = { ...REVIEW, branch: BOTTOM, head: HEAD, fingerprint: 'f' }

/** What the manual finding of that review says unless a test gives another text. */
const REVIEW_MANUAL = 'decide on a test'

/** The gate of that branch, with one row that waits for a decision. */
const GATED = { ...GATE, branch: BOTTOM, head: HEAD, fingerprint: 'f' }

/** A session with a registered plan whose bottom branch has a review and a gate with a row to decide, and two questions asked, the manual finding saying `manual`; the Workbench is not opened yet. What the host kept. */
export async function workbenchSession($: TestEngine, on: TestOn, manual = REVIEW_MANUAL) {
  const records = recordsDir(FOLDER, BOTTOM)
  const reviewed = { ...REVIEWED, results: REVIEWED.results.map(result => (result.status === 'manual' ? { ...result, text: manual } : result)) }
  const files = { [`${records}/review.json`]: JSON.stringify(reviewed), [`${records}/gate.json`]: JSON.stringify(GATED) }

  const trace = await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { files, gates: [gate(FOLDER, BOTTOM, 'fixing', { rows: GATED.rows })] })

  await ask($, 'Which flag?', { options: ['--tz', '--zone'] })
  await ask($, 'Which port?')

  return trace
}

/** A session whose `key` state reads well while it starts and is locked after, with the Workbench opened on it: the Workbench and its three columns, Work, Tasks and Review, and Needs you. */
export async function workbenchAfterBreak($: TestEngine, on: TestOn, key: 'source' | 'questions', why: string) {
  let isBroken = false

  on('state.get', { plugin: 'workflow', key } as object, (_, e, next) => (isBroken ? { deny: why } : next(e)))
  await workbenchSession($, on)
  isBroken = true

  const ui = await openWorkbench($)
  const [work, review, needs] = await columnsOf(ui)

  return { ui, work, review, needs }
}

/** The Workbench as a pane `columns` wide, 130 unless told otherwise, with the keyboard unless told otherwise. */
export async function mountWorkbench($: TestEngine, { columns = 130, isFocused = true }: WorkbenchSize = {}): Promise<WorkbenchUi> {
  return mountInbox($, { columns, isFocused, placement: 'full' })
}

/** Opens the Workbench with `/work wide` and mounts it. */
export async function openWorkbench($: TestEngine, size: WorkbenchSize = {}): Promise<WorkbenchUi> {
  await runWork($, 'wide')

  return mountWorkbench($, size)
}

/** The widths the columns have at the panes a test draws, as the design gives them: the two columns share the room left by their gap, and the last takes the remainder. */
export const WIDTHS: Readonly<Record<number, readonly number[]>> = { 100: [49, 49], 129: [63, 64], 130: [42, 42, 42], 200: [65, 65, 66] }

/** What a column of the Workbench drew: its key, its heading, its width and its text. */
export type DrawnColumn = { key: string; head: string; width: unknown; text: string }

/** The columns the Workbench drew, in order. */
export async function columnsOf(ui: WorkbenchUi): Promise<DrawnColumn[]> {
  return (await ui.findAll({ type: 'Box' })).flatMap(({ key = '', props, text }) => (key.startsWith('column-') ? [{ key, head: text.split(' ─')[0] ?? '', width: props.width, text }] : []))
}

/** A node of the drawing as plain data. */
type Node = { type: string; props?: Record<string, unknown>; children?: readonly (string | Node)[] }

/** The text of every Text under a node, in order. */
function textsUnder(node: string | Node): string[] {
  if (typeof node === 'string') return []

  const children = node.children ?? []

  return node.type === 'Text' ? [children.filter(child => typeof child === 'string').join('')] : children.flatMap(textsUnder)
}

/** The columns of the Workbench drawn, with the width each has and its texts. */
function columnsIn(node: string | Node): { width: number; texts: string[] }[] {
  if (typeof node === 'string') return []

  const key = String(node.props?.key ?? '')

  return key.startsWith('column-') ? [{ width: Number(node.props?.width), texts: textsUnder(node) }] : (node.children ?? []).flatMap(columnsIn)
}

/** Whether a text wraps at a space: prose does, and a rule, which is a heading and a run of `─` drawn as one text, does not. */
function canWrap(text: string): boolean {
  return text.includes(' ') && !text.includes('──')
}

/** The texts drawn that are wider than their own column and cannot wrap: prose is wrapped by the engine, and rules, bars and paths are not. */
export async function wideTexts(ui: WorkbenchUi): Promise<string[]> {
  const tree = (await ui.drawn()) as unknown as Node

  return columnsIn(tree).flatMap(({ width, texts }) => texts.filter(text => cellsOf(text) > width && !canWrap(text)))
}

/** The element id of the item whose Rendered and Source buttons the Workbench draws. */
export async function viewId(ui: WorkbenchUi): Promise<string> {
  const [key] = await viewKeys(ui)

  return key?.slice('source-'.length) ?? ''
}

/** The keys of the Source buttons the Workbench draws, one for each item that is open. */
export async function viewKeys(ui: WorkbenchUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).flatMap(({ key = '' }) => (key.startsWith('source-') ? [key] : []))
}

/** About `length` characters of prose in paragraphs, each with `name` in it. */
export function longProse(name: string, length: number): string {
  const paragraph = `The ${name} names the zone of a time, and what it was before.\n\n`

  return paragraph.repeat(Math.ceil(length / paragraph.length))
}

/** How many characters the engine did not draw for want of room, by what it says where it stopped. It cuts the tree a test sees as it cuts the one on screen, so this is its own count and not one made here. */
export async function undrawnSize(ui: WorkbenchUi): Promise<number> {
  return [...JSON.stringify(await ui.drawn()).matchAll(/([\d,]+) more characters?, not drawn/g)].reduce((sum, [, count = '']) => sum + Number(count.replaceAll(',', '')), 0)
}

/** The lines of the Workbench that say a text is cut and where it is whole, in order. */
export async function cutLines(ui: WorkbenchUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Text', text: /^(Cut|Left out) here\. / })).map(({ text }) => text)
}
