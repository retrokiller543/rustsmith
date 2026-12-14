import type { EngineInterface, On, PaneOpenArgs } from 'claude-code'

import { messageOf, orTell, TOO_LONG } from './errors'
import { settleOn } from './inbox/focus'
import { TAB_NAMES } from './pane-titles'
import { clearEnded, DEFAULT_TAB, forgetDrawn, type FullSeat, keepPlace, type Place, readDrawn, readPlace, type Seat, type Tab, tabNamed, viewOf, WORK_PANE } from './panes'

/** The word after the tab name that asks for a full view. */
const FULL = 'full'

/** The one tab that has a full view of its own, the Reader. */
const FULL_TAB: Tab = 'inbox'

/** The word that asks for the Workbench. */
const WIDE = 'wide'

/** What each full view is called. */
const VIEW_NAMES: Readonly<Record<FullSeat, string>> = { reader: 'Reader', workbench: 'Workbench' }

/** The rows the docked pane asks for, which the engine gives it above the prompt of a terminal too narrow for a dock, instead of a third of the window: enough for a card with its answer between the rows that stay. A dock beside the transcript has its own height. */
const DOCKED_ROWS = 24

/** The command that opens the sidebar. */
export const COMMAND = 'work'

/** The arguments of `/work` that name a seat, as the command's usage lists them. */
export const SEAT_ARGUMENTS = [`${FULL_TAB} ${FULL}`, WIDE]

/** What the person is told when leaving a full view did not bring them back to where they came from. */
const LEAVE_FAILED = 'The tab you came from could not be shown'

/** What the person types to open the Reader. */
export const READER_COMMAND = `/${COMMAND} ${FULL_TAB} ${FULL}`

/** What a seat is titled: the Workbench, Needs you for the Reader, which shows nothing else whatever tab it came from, and for the dock the tab. */
function titleOf({ seat, tab }: Place): string {
  if (seat === 'workbench') return VIEW_NAMES.workbench

  return TAB_NAMES[seat === 'reader' ? 'inbox' : tab]
}

/** What to ask the engine to open for a place: the pane with the keyboard, docked, or as a full view that Escape leaves. */
function askFor(place: Place): PaneOpenArgs {
  if (place.seat === 'dock') return { id: WORK_PANE, title: TAB_NAMES[DEFAULT_TAB], focus: true, rows: DOCKED_ROWS }

  return { id: WORK_PANE, title: titleOf(place), focus: true, placement: FULL, closeOnEscape: true }
}

/** The place the person is in, to go back to when a seat does not open. The dock opens whatever is wrong with the state, so for it a place that cannot be read is told to the person and is the Work tab; a full view is not opened without one. */
async function placeBefore($: EngineInterface, to: Seat): Promise<Place> {
  return readPlace($).catch((error: unknown) => {
    if (to !== 'dock') throw error

    $.ui.toast(`The last tab could not be read: ${messageOf(error)}`)

    return { seat: 'dock', tab: DEFAULT_TAB }
  })
}

/** Keeps the place that is about to open, which says what is drawn there: for a full view it has to be kept, while a dock that is not kept is told and opens on the tab that was. */
async function keepNext($: EngineInterface, place: Place) {
  const keeping = keepPlace($, place)

  await (place.seat === 'dock' ? orTell($, 'The tab could not be kept', keeping) : keeping)
}

/** The engine did not place the pane, and says why; `reason` is its answer. */
export class NotPlacedError extends Error {
  constructor(readonly reason: string) {
    super(reason)
  }
}

/** Opens a seat of the pane on a tab, the one the person is on when none is given, which a full view goes back to, and rejects with a `NotPlacedError` of the engine's reason when the pane was not placed, which the engine only answers. The place is kept before the engine is asked, so that the first drawing is the right one, and put back, as it is drawn, when a full view does not open; a dock that is not placed waits undrawn for a wider terminal, and is then drawn on the tab that was asked for. */
export async function goTo($: EngineInterface, seat: Seat, tab?: Tab) {
  const [before, drawn] = await Promise.all([placeBefore($, seat), seat === 'dock' ? null : readDrawn($)])
  const back = drawn ?? before
  const place = { seat, tab: tab ?? before.tab }

  forgetDrawn()
  void orTell($, 'That a full view ended could not be forgotten', clearEnded($))

  try {
    await keepNext($, place)

    const opened = await $.ui.open(askFor(place))

    if (!opened.isPlaced) throw new NotPlacedError(opened.reason)
  } catch (error) {
    if (seat !== 'dock') await orTell($, 'The last tab could not be kept', keepPlace($, back))

    throw error
  }

  void settleOn($, viewOf(place))
}

/** Why a seat was not opened, as `goTo` rejects with it; null when it was opened. */
export async function refusalOf($: EngineInterface, seat: Seat, tab?: Tab): Promise<string | null> {
  return goTo($, seat, tab).then(() => null, messageOf)
}

/** Goes to a seat for a control, and tells the person when it does not open. The control returns this promise from its press: an open made once the press is over counts as unasked, and the engine docks a full view then and still answers that it is placed. */
export async function press($: EngineInterface, seat: Seat, tab?: Tab) {
  await orTell($, seat === 'dock' ? 'The tab could not be shown' : `The ${VIEW_NAMES[seat]} was not opened`, goTo($, seat, tab))
}

/** Opens what `/work` asked for and says how it went. A full view that did not open says why, and the docked tab is opened in its place. */
export async function showSeat($: EngineInterface, place: Place): Promise<string> {
  const { seat, tab } = place
  const refusal = await refusalOf($, seat, tab)

  if (refusal === null) return seat === 'dock' ? `Work sidebar opened on ${titleOf(place)}.` : `${titleOf(place)} opened as a full view.`

  if (seat === 'dock') return `Work sidebar not shown: ${refusal}`

  return `${titleOf(place)} was not opened as a full view: ${refusal}. ${await showSeat($, { seat: 'dock', tab })}`
}

/** What a `/work` argument asks for: without one the last full view of the session, else the Work tab; a tab, `inbox full` or `wide`; null for any other. */
export async function wanted($: EngineInterface, args: string): Promise<Place | null> {
  const [name = '', mode, ...rest] = args.trim().split(/\s+/)
  const tab = tabNamed(name)

  if (rest.length > 0) return null

  if (name === '') return lastPlace($)

  if (name === WIDE) return mode === undefined ? { seat: 'workbench', tab: DEFAULT_TAB } : null

  if (tab === undefined || (mode !== undefined && (mode !== FULL || tab !== FULL_TAB))) return null

  return { seat: mode === undefined ? 'dock' : 'reader', tab }
}

/** The full view the person was last in, on the tab it came from; the dock opens on Work, as `/work` always did, also when the last place cannot be read, which the person is told. */
async function lastPlace($: EngineInterface): Promise<Place> {
  const last = await placeBefore($, 'dock')

  return last.seat === 'dock' ? { seat: 'dock', tab: DEFAULT_TAB } : last
}

/** Closes the panes an earlier version of the mod left open, which nothing draws any more; one that cannot be closed is told and stops nothing. */
export async function closeOldPanes($: EngineInterface) {
  const problem = 'A pane of an earlier version could not be closed'

  await orTell($, problem, $.ui.panes().then(async panes => {
    for (const { id } of panes) if (id !== WORK_PANE) await orTell($, problem, $.ui.close({ id }))
  }))
}

/** Puts the dock in the place of a full view that the person left, on the tab it came from and with the keyboard, and says whether that worked; when it did not they are told why. */
async function isBackInDock($: EngineInterface): Promise<boolean> {
  return goTo($, 'dock').then(
    () => true,
    (error: unknown) => {
      $.ui.toast(`${LEAVE_FAILED}: ${messageOf(error)}`)

      return false
    },
  )
}

/** Escape in a full view reaches the mod as a close by the person, which is refused: the pane goes back to the dock instead. Any other close goes on, and so does one for which the dock could not be shown or that took too long; the seat is then the dock, so that `/work` opens the sidebar there. */
export function registerSeatHooks(on: On) {
  on('ui.close', { id: WORK_PANE }, async ($, e, next) => {
    const isLeaving = e.origin.kind === 'person' && (await readDrawn($)).seat !== 'dock'

    if (isLeaving && (await isBackInDock($))) return { value: undefined }

    const result = await next(e)

    await orTell($, 'The seat could not be kept', readPlace($).then(({ tab }) => keepPlace($, { seat: 'dock', tab })))

    return result
  }).catch(($, e, next) => {
    $.ui.toast(`${LEAVE_FAILED}: ${next.error.message ?? TOO_LONG}`)

    return next(e)
  })
}
