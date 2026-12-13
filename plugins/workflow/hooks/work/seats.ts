import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PaneCloseOrigin, PaneOpenArgs, UiOpenResult } from 'claude-code'

import type { Seat } from '../../types'
import { messageOf, orTell, TOO_LONG } from './errors'
import { openingTitles, TAB_NAMES, TABS, type Tab } from './pane-titles'
import { type DockedPane, INBOX_PANE, READER_PANE } from './panes'

/** The word after the tab name that asks for a full seat. */
const FULL = 'full'

/** The name of the one tab that has a full seat, the Reader. */
const FULL_TAB = 'inbox'

/** The name of the tab `/work` opens when the last seat was the dock. */
const DEFAULT_TAB = 'work'

/** Every seat there is, so that a stored value is told from one that is not. */
const SEATS: Readonly<Record<Seat, true>> = { dock: true, reader: true }

/** What `/work` is asked to open: a seat, and the docked tab it comes from or goes back to. */
export type Wanted = { seat: Seat; tab: Tab }

/** The command that opens the sidebar. */
export const COMMAND = 'work'

/** The arguments of `/work` that name a seat, as the command's usage lists them. */
export const SEAT_ARGUMENTS = `${FULL_TAB} ${FULL}`

/** What the person is told when leaving the Reader did not bring them back to their tab. */
const LEAVE_FAILED = 'The tab you came from could not be shown'

/** What the person types to open the Reader. */
export const READER_COMMAND = `/${COMMAND} ${SEAT_ARGUMENTS}`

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

/** The docked tab a full seat goes back to; the Needs you tab for a stored value that names none. */
async function readFrom($: EngineInterface): Promise<DockedPane> {
  return tabAt(await read($, seatFrom))?.id ?? INBOX_PANE
}

/** Keeps the seat the person is in, and for a full seat the docked tab it goes back to. */
async function remember($: EngineInterface, now: Seat, from: DockedPane) {
  await update($, seat, () => now)

  if (now !== 'dock') await update($, seatFrom, () => from)
}

/** What to ask the engine to open for a seat: the docked tab with the keyboard, or the Reader as a full seat that Escape leaves. */
async function askFor($: EngineInterface, to: Seat, from: DockedPane): Promise<PaneOpenArgs> {
  if (to === 'dock') return { id: from, title: (await openingTitles($))[from], focus: true }

  return { id: READER_PANE, title: TAB_NAMES[from], focus: true, placement: 'full', closeOnEscape: true }
}

/** Closes the Reader that the engine did not place, which it keeps open and undrawn and would draw once the terminal widens; a close that fails is added to the reason rather than replacing it. */
async function withdrawn($: EngineInterface, reason: string): Promise<UiOpenResult> {
  const failure = await $.ui.close({ id: READER_PANE }).then(
    () => '',
    (error: unknown) => ` (it could not be closed either: ${messageOf(error)})`,
  )

  return { isPlaced: false, reason: `${reason}${failure}` }
}

/** Opens a seat, from the docked tab `from`. The seat is kept only once the engine placed the pane, so a pane that was not placed leaves the seat where it was and, for the Reader, is closed; the answer says why not. */
export async function openSeat($: EngineInterface, to: Seat, from: DockedPane): Promise<UiOpenResult> {
  const opened = await $.ui.open(await askFor($, to, from))

  if (!opened.isPlaced) return to === 'reader' ? withdrawn($, opened.reason) : opened

  await orTell($, 'The seat could not be remembered', remember($, to, from))

  return opened
}

/** Waits for a pane that was asked for, and rejects with the engine's reason when it was not placed, which the engine only answers. */
export async function placed(opening: Promise<UiOpenResult>) {
  const opened = await opening

  if (!opened.isPlaced) throw new Error(opened.reason)
}

/** Opens what `/work` asked for and says how it went. A full seat that was not placed says why and leaves the docked tab open in its place. */
export async function showSeat($: EngineInterface, { seat: to, tab }: Wanted): Promise<string> {
  const opened = await openSeat($, to, tab.id)

  if (opened.isPlaced) return to === 'dock' ? `Work sidebar opened on ${tab.name}.` : `${tab.name} opened as a full seat.`

  if (to === 'dock') return `Work sidebar not shown: ${opened.reason}`

  return `${tab.name} was not opened as a full seat: ${opened.reason}. ${await showSeat($, { seat: 'dock', tab })}`
}

/** What a `/work` argument asks for: without one the last seat of the session, else a tab, or `inbox full`; null for any other. */
export async function wanted($: EngineInterface, args: string): Promise<Wanted | null> {
  const [name = '', mode, ...rest] = args.trim().split(/\s+/)

  if (rest.length > 0) return null

  if (name === '') return lastSeat($)

  const tab = tabNamed(name)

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

/** After the Reader closed: the seat is the dock again whoever closed it, and when the person closed it the docked tab they came from takes the keyboard back, on the item that was open there, since the focus is shared. A tab that was closed meanwhile stays closed. Rejects with the engine's reason when the tab is not placed. */
async function leave($: EngineInterface, closedBy: PaneCloseOrigin['kind']) {
  const back = await readFrom($)

  await remember($, 'dock', back)

  if (closedBy === 'person' && (await $.ui.panes()).some(pane => pane.id === back)) await placed($.ui.open(await askFor($, 'dock', back)))
}

/** When the Reader closes, the person goes back to the tab they came from. The pane is closed before that starts, so a failure is told whether or not the close went on, and the close stands. */
export function registerSeatHooks(on: On) {
  on('ui.close', { id: READER_PANE }, async ($, e, next) => {
    const result = await next(e)

    await orTell($, LEAVE_FAILED, leave($, e.origin.kind))

    return result
  }).catch(($, e, next) => {
    $.ui.toast(`${LEAVE_FAILED}: ${next.error.message ?? TOO_LONG}`)

    return next(e)
  })
}
