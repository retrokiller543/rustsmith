import { atom, read, update } from 'claude-code'
import type { EngineInterface, RenderInput } from 'claude-code'

import type { Seat, Tab } from '../../types'

export type { Seat, Tab }

/** The one pane of the sidebar. Its tabs and its full views are drawn inside it, since the engine gives the whole window only to the pane that has the keyboard. */
export const WORK_PANE = 'workflow-work'

/** The tabs, in the order the tab bar has them. */
export const TABS: readonly Tab[] = ['work', 'inbox', 'tasks', 'review']

/** The tab `/work` opens on, and the one a stored value that names none stands for. */
export const DEFAULT_TAB: Tab = 'work'

/** Every seat there is, so that a stored value is told from one that is not. */
const SEATS: Readonly<Record<Seat, true>> = { dock: true, reader: true, workbench: true }

/** A view that takes the whole window. */
export type FullSeat = Exclude<Seat, 'dock'>

/** What the pane draws: one of its tabs, or a full view. */
export type View = Tab | FullSeat

/** A view that draws Needs you: its tab, the Reader, or the Workbench, which has it as a column. */
export type NeedsYouView = 'inbox' | FullSeat

/** Where the person is: the seat, and the tab, which under a full view is the one it goes back to. */
export type Place = { seat: Seat; tab: Tab }

/** Where the engine put the pane. */
export type Placement = RenderInput<'Pane'>['props']['placement']

/** A key that opens a full view, and goes back in the view it opened. */
export type ViewKey = 'f' | 'w'

const seat = atom({ plugin: 'workflow', key: 'seat' } as const, 'dock' as Seat)
const tab = atom({ plugin: 'workflow', key: 'tab' } as const, DEFAULT_TAB)

/** The key of the place of the sidebar from before the one pane: the docked pane that a full view went back to. Only `takeOverOldPlace` reads it. */
const SEAT_FROM = { plugin: 'workflow', key: 'seatFrom' } as const

/** The tab each docked pane of before the one pane stood for. */
const TAB_OF_OLD_PANE: Readonly<Record<string, Tab>> = { 'workflow-inbox': 'inbox', 'workflow-work': 'work', 'workflow-review': 'review', 'workflow-tasks': 'tasks' }

let drawnAt: Placement = 'inline'

/** Whether the pane was drawn at the full seat since its seat was last opened, which tells a full view that the engine ended from one that the classic layout draws inline. */
let wasFull = false

/** The seat a stored value names; the dock for one that is missing or that another version of the mod wrote. */
function seatOf(held: unknown): Seat {
  return typeof held === 'string' && Object.hasOwn(SEATS, held) ? (held as Seat) : 'dock'
}

/** The tab that a text or a stored value names; undefined for any other. */
export function tabNamed(name: unknown): Tab | undefined {
  return TABS.find(one => one === name)
}

/** The seat and the tab the person was last in. */
export async function readPlace($: EngineInterface): Promise<Place> {
  return { seat: seatOf(await read($, seat)), tab: tabNamed(await read($, tab)) ?? DEFAULT_TAB }
}

/** Takes over, once, the place a version from before the one pane kept: the tab of the docked pane that a full view went back to, when the person was in a full view and no tab was stored yet, which a later tab always wins over. The old value is retired either way, so that it never overrides a tab stored later. */
export async function takeOverOldPlace($: EngineInterface) {
  const { value: old } = await $.state.get(SEAT_FROM)

  if (typeof old !== 'string') return

  const { value: stored } = await $.state.get({ plugin: 'workflow', key: 'tab' })
  const { value: held } = await $.state.get({ plugin: 'workflow', key: 'seat' })
  const taken = Object.hasOwn(TAB_OF_OLD_PANE, old) ? TAB_OF_OLD_PANE[old] : undefined

  if (stored === undefined && seatOf(held) !== 'dock' && taken !== undefined) await update($, tab, () => taken)

  await $.state.set(SEAT_FROM, null)
}

/** Keeps the seat and the tab the person is in. */
export async function keepPlace($: EngineInterface, place: Place) {
  await update($, tab, () => place.tab)
  await update($, seat, () => place.seat)
}

/** The place that is drawn where the engine put the pane. A full view is drawn at the full seat, and inline, which is where the engine puts it outside the fullscreen layout, unless it was drawn at the full seat since it was opened: then inline is where the pane returned to after the engine ended the view. Anywhere else the tab is drawn whatever seat is kept, since a dialog or Ctrl+C ends a full view too. */
export function placeAt(placement: Placement, kept: Place): Place {
  return placement === 'full' || (placement === 'inline' && !wasFull) ? kept : { ...kept, seat: 'dock' }
}

/** The view that is drawn at a place. */
export function viewOf({ seat: at, tab: on }: Place): View {
  return at === 'dock' ? on : at
}

/** Notes where the engine put the pane, for what happens to the pane between two drawings. */
export function noteDrawn(placement: Placement) {
  drawnAt = placement
  wasFull ||= placement === 'full'
}

/** Forgets that the pane was drawn at the full seat, as a seat that is opened starts afresh. */
export function forgetDrawn() {
  wasFull = false
}

/** The place that is drawn now, as the last drawing had it; before any, the one that is kept. */
export async function readDrawn($: EngineInterface): Promise<Place> {
  return placeAt(drawnAt, await readPlace($))
}

/** Whether a view draws Needs you. */
export function isNeedsYou(view: View): view is NeedsYouView {
  return view === 'inbox' || view === 'reader' || view === 'workbench'
}

/** The seat a key goes to from a place: `w` the Workbench, `f` the Reader from Needs you and the Workbench from any other tab, and the dock in the view the key opened. The Reader is always left by `f`, for a plan is also read from the Workbench. */
export function goalOf(key: ViewKey, { seat: at, tab: on }: Place): Seat {
  const opens = key === 'w' || on !== 'inbox' ? 'workbench' : 'reader'

  return at === opens || (key === 'f' && at === 'reader') ? 'dock' : opens
}
