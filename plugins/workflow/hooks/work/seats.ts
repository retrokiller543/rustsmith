import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PaneCloseOrigin, PaneOpenArgs, UiOpenResult } from 'claude-code'

import type { Seat } from '../../types'
import { messageOf, orTell, TOO_LONG } from './errors'
import { openingTitles, TAB_NAMES, TABS, type Tab } from './pane-titles'
import { type DockedPane, FULL_PANES, type FullSeat, INBOX_PANE, WORKBENCH_PANE } from './panes'

/** The word after the tab name that asks for a full seat. */
const FULL = 'full'

/** The name of the one tab that has a full seat of its own, the Reader. */
const FULL_TAB = 'inbox'

/** The word that asks for the Workbench. */
const WIDE = 'wide'

/** The name of the tab `/work` opens when the last seat was the dock, and the one the Workbench goes back to when it was opened by `/work wide`. */
const DEFAULT_TAB = 'work'

/** What the Workbench is titled. */
const WORKBENCH_TITLE = 'Workbench'

/** Every seat there is, so that a stored value is told from one that is not. */
const SEATS: Readonly<Record<Seat, true>> = { dock: true, reader: true, workbench: true }

/** What `/work` is asked to open: a seat, and the docked tab it comes from or goes back to. */
export type Wanted = { seat: Seat; tab: Tab }

/** The command that opens the sidebar. */
export const COMMAND = 'work'

/** The arguments of `/work` that name a seat, as the command's usage lists them. */
export const SEAT_ARGUMENTS = [`${FULL_TAB} ${FULL}`, WIDE]

/** What the person is told when leaving a full seat did not bring them back to where they came from. */
const LEAVE_FAILED = 'The tab you came from could not be shown'

/** What the person types to open the Reader. */
export const READER_COMMAND = `/${COMMAND} ${FULL_TAB} ${FULL}`

const seat = atom({ plugin: 'workflow', key: 'seat' } as const, 'dock' as Seat)
const seatFrom = atom({ plugin: 'workflow', key: 'seatFrom' } as const, INBOX_PANE as DockedPane)

/** The seat a stored value names; the dock for one that is missing or that a later or earlier version of the mod wrote. */
function seatOf(held: unknown): Seat {
  return typeof held === 'string' && Object.hasOwn(SEATS, held) ? (held as Seat) : 'dock'
}

/** The tab that has this pane id. */
function tabAt(id: unknown): Tab | undefined {
  return Object.values(TABS).find(tab => tab.id === id)
}

/** The tab that has this name, which is only an own entry of `TABS`. */
function tabNamed(name: string): Tab | undefined {
  return Object.hasOwn(TABS, name) ? TABS[name] : undefined
}

/** The seat the person was last in. */
async function readSeat($: EngineInterface): Promise<Seat> {
  return seatOf(await read($, seat))
}

/** The docked tab the full seat that is open goes back to, as kept when it opened; the Needs you tab for a stored value that names none. A caller that opens one full seat from the other hands this on as the tab to go back to. */
export async function readFrom($: EngineInterface): Promise<DockedPane> {
  return tabAt(await read($, seatFrom))?.id ?? INBOX_PANE
}

/** Keeps the seat the person is in; for a full seat also the docked tab it goes back to. */
async function remember($: EngineInterface, now: Seat, from: DockedPane) {
  await update($, seat, () => now)

  if (now !== 'dock') await update($, seatFrom, () => from)
}

/** What a seat is called: the Workbench, the Needs you tab for the Reader, which shows nothing else whatever tab it came from, and for the dock the tab it opens on. */
function seatName(to: Seat, tab: Tab): string {
  if (to === 'workbench') return WORKBENCH_TITLE

  return to === 'reader' ? TAB_NAMES[INBOX_PANE] : tab.name
}

/** What to ask the engine to open for a seat: the docked tab with the keyboard, or a full seat that Escape leaves. */
async function askFor($: EngineInterface, to: Seat, from: DockedPane): Promise<PaneOpenArgs> {
  if (to === 'dock') return { id: from, title: (await openingTitles($))[from], focus: true }

  return { id: FULL_PANES[to], title: seatName(to, { id: from, name: TAB_NAMES[from] }), focus: true, placement: 'full', closeOnEscape: true }
}

/** Closes the full seat that the engine did not place, which it keeps open and undrawn and would draw once the terminal widens; a close that fails is added to the reason rather than replacing it. */
async function withdrawn($: EngineInterface, pane: FullSeat, reason: string): Promise<UiOpenResult> {
  const failure = await $.ui.close({ id: FULL_PANES[pane] }).then(
    () => '',
    (error: unknown) => ` (it could not be closed either: ${messageOf(error)})`,
  )

  return { isPlaced: false, reason: `${reason}${failure}` }
}

/** Closes the full seat that is open besides `to`, which has no use once the new seat took its place; one that cannot be closed is told by name and the new seat stays. */
async function closeOther($: EngineInterface, to: FullSeat) {
  const other = to === 'reader' ? 'workbench' : 'reader'
  const name = other === 'workbench' ? WORKBENCH_TITLE : 'Reader'
  const isOpen = (await $.ui.panes()).some(one => one.id === FULL_PANES[other])

  if (isOpen) await orTell($, `The ${name} could not be closed`, $.ui.close({ id: FULL_PANES[other] }))
}

/** Opens a seat, from the docked tab `from`, which a full seat goes back to. The seat is kept only once the engine placed the pane, so a pane that was not placed leaves the seat where it was and, for a full seat, is closed; the answer says why not. A full seat that is placed takes the place of the other one that is open. */
export async function openSeat($: EngineInterface, to: Seat, from: DockedPane): Promise<UiOpenResult> {
  const opened = await $.ui.open(await askFor($, to, from))

  if (!opened.isPlaced) return to === 'dock' ? opened : withdrawn($, to, opened.reason)

  await orTell($, 'The seat could not be remembered', remember($, to, from))

  if (to !== 'dock') await closeOther($, to)

  return opened
}

/** Waits for a pane that was asked for, and rejects with the engine's reason when it was not placed, which the engine only answers. */
export async function placed(opening: Promise<UiOpenResult>) {
  const opened = await opening

  if (!opened.isPlaced) throw new Error(opened.reason)
}

/** Goes from a full seat to the docked tab it came from, which takes the keyboard, and closes the full seat. Rejects with the engine's reason when the tab is not placed, and the full seat stays. */
export async function backToDock($: EngineInterface, pane: FullSeat) {
  await placed(openSeat($, 'dock', await readFrom($)))
  await $.ui.close({ id: FULL_PANES[pane] })
}

/** Opens what `/work` asked for and says how it went. A full seat that was not placed says why and leaves the docked tab open in its place. */
export async function showSeat($: EngineInterface, { seat: to, tab }: Wanted): Promise<string> {
  const opened = await openSeat($, to, tab.id)

  if (opened.isPlaced) return to === 'dock' ? `Work sidebar opened on ${tab.name}.` : `${seatName(to, tab)} opened as a full seat.`

  if (to === 'dock') return `Work sidebar not shown: ${opened.reason}`

  return `${seatName(to, tab)} was not opened as a full seat: ${opened.reason}. ${await showSeat($, { seat: 'dock', tab })}`
}

/** What a `/work` argument asks for: without one the last seat of the session, else a tab, `inbox full` or `wide`; null for any other. */
export async function wanted($: EngineInterface, args: string): Promise<Wanted | null> {
  const [name = '', mode, ...rest] = args.trim().split(/\s+/)
  const tab = tabNamed(name === WIDE ? DEFAULT_TAB : name)

  if (rest.length > 0) return null

  if (name === '') return lastSeat($)

  if (name === WIDE) return mode === undefined && tab !== undefined ? { seat: 'workbench', tab } : null

  if (tab === undefined || (mode !== undefined && (mode !== FULL || name !== FULL_TAB))) return null

  return { seat: mode === undefined ? 'dock' : 'reader', tab }
}

/** The seat the person was last in, on the tab it came from; the dock opens on Work, as `/work` always did. A seat that cannot be read is told to the person in a toast and is the dock, which opens whatever is wrong with the state. */
async function lastSeat($: EngineInterface): Promise<Wanted | null> {
  const last = await readSeat($).catch((error: unknown): Seat => {
    $.ui.toast(`The last seat could not be read: ${messageOf(error)}`)

    return 'dock'
  })
  const tab = last === 'dock' ? tabNamed(DEFAULT_TAB) : tabAt(await readFrom($))

  return tab === undefined ? null : { seat: last, tab }
}

/** After a full seat closed: when it is no longer the seat, because another took its place or the person went back to the dock, nothing changes. Else the seat is the dock again whoever closed it, and when the person closed it the docked tab they came from takes the keyboard back, on the item that was open there, since the focus is shared. A tab that was closed meanwhile stays closed. Rejects with the engine's reason when the tab is not placed. */
async function leave($: EngineInterface, pane: FullSeat, closedBy: PaneCloseOrigin['kind']) {
  if ((await readSeat($)) !== pane) return

  const from = await readFrom($)

  await remember($, 'dock', from)

  if (closedBy === 'person' && (await $.ui.panes()).some(one => one.id === from)) await placed($.ui.open(await askFor($, 'dock', from)))
}

/** When a full seat closes, the person goes back to where they came from. The pane is closed before that starts, so a failure is told whether or not the close went on, and the close stands. */
export function registerSeatHooks(on: On) {
  on('ui.close', { id: Object.values(FULL_PANES) }, async ($, e, next) => {
    const result = await next(e)

    await orTell($, LEAVE_FAILED, leave($, e.id === WORKBENCH_PANE ? 'workbench' : 'reader', e.origin.kind))

    return result
  }).catch(($, e, next) => {
    $.ui.toast(`${LEAVE_FAILED}: ${next.error.message ?? TOO_LONG}`)

    return next(e)
  })
}
