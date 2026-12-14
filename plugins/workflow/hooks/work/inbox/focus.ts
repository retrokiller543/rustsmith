import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { orTell, TOO_LONG } from '../errors'
import { isNeedsYou, type NeedsYouView, readDrawn, type View, viewOf, WORK_PANE } from '../panes'
import { scopedInbox } from '../scope/inbox'
import { cardKeys, elementIds } from '../view/inbox'
import type { Shown } from '../view/inbox-card'
import { toggled } from './expanded'
import { readQuestions } from './questions'
import { keepTypedOf } from './typed'

export const NO_FOCUS: string | null = null
export const EMPTY_SOURCE: string[] = []

/** What the person is told when the card they went to does not open. */
export const OPEN_FAILED = 'The card could not be opened'

/** The element keys of an item: the prefix of each, and whether a number follows the item's id. */
const ELEMENTS: Readonly<Record<string, boolean>> = { open: false, choice: true, answer: false, more: false, undo: false, seen: false, back: false, next: false, rendered: false, source: false, jump: true }

const focus = atom({ plugin: 'workflow', key: 'focus' } as const, NO_FOCUS)
const source = atom({ plugin: 'workflow', key: 'source' } as const, EMPTY_SOURCE)

/** The key of the card that has focus: the one stored while it is still among `keys`, else the first. */
export async function readFocus($: EngineInterface, keys: readonly string[]): Promise<string | null> {
  return focusAmong(await read($, focus), keys)
}

/** The held focus while it is still among `keys`, else the first of them, else none. */
export function focusAmong(held: unknown, keys: readonly string[]): string | null {
  return typeof held === 'string' && keys.includes(held) ? held : (keys[0] ?? null)
}

/** Whether the stored focus is on an item that is gone, so that the first one left took its place. */
export async function isFocusGone($: EngineInterface, keys: readonly string[]): Promise<boolean> {
  const held = await read($, focus)

  return typeof held === 'string' && !keys.includes(held)
}

/** Moves the focus to the card with this key, whose field is then the only one with typed text, and answers whether it moved; nothing is written, and so nothing redrawn, when it is there already. */
export async function focusOn($: EngineInterface, key: string): Promise<boolean> {
  if ((await read($, focus)) === key) return false

  keepTypedOf(key)
  await update($, focus, () => key)

  return true
}

/** Scrolls the pane to its start. The window only follows what was opened, which stands without it, so one that does not move is no failure. */
async function scrollToStart($: EngineInterface) {
  await $.ui.scroll({ in: WORK_PANE, to: 'start' }).catch(() => undefined)
}

/** Goes to the start of what the Reader scrolls; the other views, which scroll all their cards as one, stay where they are. */
export async function toStart($: EngineInterface, view: NeedsYouView) {
  if (view === 'reader') await scrollToStart($)
}

/** Opens the card with this key in a view: the focus moves there, and a Reader that showed another item goes to the start of this one. */
export async function openIn($: EngineInterface, view: NeedsYouView, key: string) {
  if (await focusOn($, key)) await toStart($, view)
}

/** Moves the focus ring of the pane. It only follows what the person did, which stands without it, so a ring the engine does not move is no failure. */
async function ringTo($: EngineInterface, key: string) {
  await $.ui.focus({ requestId: WORK_PANE, key }).catch(() => undefined)
}

/** Opens an item in a view and puts the ring on an element of it, so that the window of the pane scrolls to it. */
export async function openAt($: EngineInterface, view: NeedsYouView, { card }: Shown, element: string) {
  await orTell($, OPEN_FAILED, openIn($, view, card))
  await ringTo($, element)
}

/** The element id of the item whose card has the stored focus; undefined when none has or it is gone. */
async function focusedId($: EngineInterface): Promise<string | undefined> {
  const held = await read($, focus)
  const items = await scopedInbox($, await readQuestions($))

  return elementIds(items)[cardKeys(items).findIndex(key => key === held)]
}

/** Moves the window of the pane, whose views share it, to where a view that just took the place of another is read from: the open card on the Needs you tab, and the start of any other. It only follows the change, which stands without it, so what cannot be read leaves the window at the start. */
export async function settleOn($: EngineInterface, view: View) {
  const id = view === 'inbox' ? await focusedId($).catch(() => undefined) : undefined

  await (id === undefined ? scrollToStart($) : ringTo($, `open-${id}`))
}

/** The keys of the items shown as their source text. */
export async function readSource($: EngineInterface): Promise<string[]> {
  return sourceOf(await read($, source))
}

/** Whether the item with this card key is shown as its source text. */
export async function isSourceShown($: EngineInterface, card: string): Promise<boolean> {
  return (await readSource($)).includes(card)
}

/** The keys a stored value holds; none for a value of another shape. */
function sourceOf(held: unknown): string[] {
  return Array.isArray(held) ? held.filter(one => typeof one === 'string') : []
}

/** Shows an item as its source text, or as drawn again. */
export async function toggleSource($: EngineInterface, key: string) {
  await update($, source, current => toggled(sourceOf(current), key))
}

/** Whether `body` is `id` and a number after it. */
function isNumbered(body: string, id: string): boolean {
  return body.startsWith(`${id}-`) && /^\d+$/.test(body.slice(id.length + 1))
}

/** The id, of `ids`, of the item an element of the tab belongs to; null for one that belongs to none, as `send`. An id is matched whole, for one may be the start or the end of another. */
export function itemOfElement(element: string, ids: readonly string[]): string | null {
  const [prefix = '', ...rest] = element.split('-')
  const body = rest.join('-')
  const isIndexed = ELEMENTS[prefix]

  if (isIndexed === undefined) return null

  return ids.find(id => (isIndexed ? isNumbered(body, id) : body === id)) ?? null
}

/** Opens the card of the item an element of the pane belongs to, when Needs you is drawn; an element of none leaves the focus where it is. */
async function follow($: EngineInterface, element: string) {
  const view = viewOf(await readDrawn($))

  if (!isNeedsYou(view)) return

  const items = await scopedInbox($, await readQuestions($))
  const ids = elementIds(items)
  const id = itemOfElement(element, ids)
  const card = id === null ? undefined : cardKeys(items)[ids.indexOf(id)]

  if (card !== undefined) await openIn($, view, card)
}

/** Follows the focus ring of the views that draw Needs you, the Workbench among them: the item an element belongs to gets the focus, by the key of its card. The ring moves whatever becomes of that, and a failure is told to the person. */
export function registerFocusHooks(on: On) {
  on('ui.focus', { requestId: WORK_PANE }, async ($, e, next) => {
    if (e.element !== undefined) await orTell($, OPEN_FAILED, follow($, e.element))

    return next(e)
  }).catch(($, e, next) => {
    if (!next.called) $.ui.toast(`${OPEN_FAILED}: ${next.error.message ?? TOO_LONG}`)

    return next(e)
  })
}
