import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { slug } from '../view/inbox'
import { uniqueKeys } from '../view/shared'
import { collectInbox } from './collect'
import { readQuestions } from './questions'
import { INBOX_PANE } from './register'

export const NO_FOCUS: string | null = null
export const EMPTY_SOURCE: string[] = []

/** The element keys of an item: the prefix of each, and whether a number follows the item's id. */
const ELEMENTS: Readonly<Record<string, boolean>> = { short: true, answer: false, more: false }

const focus = atom({ plugin: 'workflow', key: 'focus' } as const, NO_FOCUS)
const source = atom({ plugin: 'workflow', key: 'source' } as const, EMPTY_SOURCE)

/** The element id of each of the items, in order, as the tab draws them. */
export function slugsOf(keys: readonly string[]): string[] {
  return uniqueKeys(keys.map(slug))
}

/** The id of the item that has focus: the one stored while it is still among `ids`, else the first. */
export async function readFocus($: EngineInterface, ids: readonly string[]): Promise<string | null> {
  return focusAmong(await read($, focus), ids)
}

/** The held focus while it is still among `ids`, else the first of them, else none. */
export function focusAmong(held: unknown, ids: readonly string[]): string | null {
  return typeof held === 'string' && ids.includes(held) ? held : (ids[0] ?? null)
}

/** Moves the focus to an item; nothing is written, and so nothing redrawn, when it is there already. */
export async function focusOn($: EngineInterface, id: string) {
  if ((await read($, focus)) === id) return

  await update($, focus, () => id)
}

/** The ids of the items shown as their source text. */
export async function readSource($: EngineInterface): Promise<string[]> {
  return sourceOf(await read($, source))
}

/** The ids a stored value holds; none for a value of another shape. */
function sourceOf(held: unknown): string[] {
  return Array.isArray(held) ? held.filter(one => typeof one === 'string') : []
}

/** The ids with `id` added, or taken out when it is there. */
export function toggled(held: unknown, id: string): string[] {
  const ids = sourceOf(held)

  return ids.includes(id) ? ids.filter(one => one !== id) : [...ids, id]
}

/** Shows an item as its source text, or as drawn again. */
export async function toggleSource($: EngineInterface, id: string) {
  await update($, source, current => toggled(current, id))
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

/** Follows the focus ring of the Needs you pane: the item an element belongs to gets the focus. */
export function registerFocusHooks(on: On) {
  on('ui.focus', { requestId: INBOX_PANE }, async ($, e, next) => {
    if (e.element !== undefined) {
      const ids = slugsOf(collectInbox(await readQuestions($)).map(item => item.key))
      const id = itemOfElement(e.element, ids)

      if (id !== null) await focusOn($, id)
    }

    return next(e)
  })
}
