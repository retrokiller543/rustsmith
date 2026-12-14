import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { INBOX_PANE } from '../panes'
import { cardKeys, elementIds } from '../view/inbox'
import { collectInbox } from './collect'
import { toggled } from './expanded'
import { readQuestions } from './questions'

export const NO_FOCUS: string | null = null
export const EMPTY_SOURCE: string[] = []

/** The element keys of an item: the prefix of each, and whether a number follows the item's id. */
const ELEMENTS: Readonly<Record<string, boolean>> = { open: false, choice: true, answer: false, more: false, undo: false, seen: false, back: false, next: false }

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

/** Moves the focus to the card with this key; nothing is written, and so nothing redrawn, when it is there already. */
export async function focusOn($: EngineInterface, key: string) {
  if ((await read($, focus)) === key) return

  await update($, focus, () => key)
}

/** The keys of the items shown as their source text. */
export async function readSource($: EngineInterface): Promise<string[]> {
  return sourceOf(await read($, source))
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

/** Follows the focus ring of the Needs you pane: the item an element belongs to gets the focus, by the key of its card. */
export function registerFocusHooks(on: On) {
  on('ui.focus', { requestId: INBOX_PANE }, async ($, e, next) => {
    if (e.element !== undefined) {
      const items = collectInbox(await readQuestions($))
      const ids = elementIds(items)
      const id = itemOfElement(e.element, ids)
      const card = id === null ? undefined : cardKeys(items)[ids.indexOf(id)]

      if (card !== undefined) await focusOn($, card)
    }

    return next(e)
  })
}
