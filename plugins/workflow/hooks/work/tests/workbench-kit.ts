import { recordsDir } from '../record-files'
import { PANE, type TestEngine, type TestOn } from './fixtures'
import { ask, type InboxUi } from './inbox-kit'
import { BOTTOM, FOLDER } from './items-kit'
import { gate, registeredPlan, UPPER_FOLDER } from './registered-kit'
import { HEAD, GATE, REVIEW } from './review-kit'
import { runWork, texts } from './session-kit'
import { cellsOf } from '../view/cells'
import { startWork } from './work-tab-kit'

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

/** The Workbench as a pane `columns` wide, 130 unless told otherwise, with the keyboard unless told otherwise. */
export async function mountWorkbench($: TestEngine, { columns = 130, isFocused = true }: WorkbenchSize = {}): Promise<WorkbenchUi> {
  return $.ui.mount({ ...PANE, requestId: 'workflow-workbench', props: { ...PANE.props, title: 'Workbench', bodyColumns: columns, isFocused, placement: 'full' } })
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

/** The texts drawn that are wider than the widest column of a Workbench `columns` wide and have no space to wrap at: prose is wrapped by the engine, and rules, bars and paths are not. */
export async function wideTexts(ui: WorkbenchUi, columns: number): Promise<string[]> {
  const widest = Math.max(...(WIDTHS[columns] ?? [columns]))

  return (await texts(ui)).filter(text => cellsOf(text) > widest && !text.includes(' '))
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
