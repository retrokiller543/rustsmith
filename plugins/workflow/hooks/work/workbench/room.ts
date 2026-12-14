import type { RenderElement, RenderNode } from 'claude-code'

import { fitted } from '../view/cells'
import { type InboxView, openedItem, shownItems } from '../view/inbox'
import type { DrawnText } from '../view/markdown'
import { shownLine, startOf } from '../view/plan-text'

/** A long text of the Workbench: the id its drawing is kept under, that drawing, the stored text it was made from, which is null for code, and how another text is drawn in its place. */
export type LongText = { id: string; drawn: RenderElement; text: string | null; redraw: (text: string) => Promise<RenderElement | undefined>; cut: (drawn: RenderElement | undefined) => RenderElement }

/** An element as plain data: what it draws is in its children and some of its props. */
type Plain = { props?: Readonly<Record<string, unknown>>; children?: readonly RenderNode[] }

/** How many characters the Workbench draws. The engine draws the first 100,000 of a pane in the order they are written, so the bar that sends the answers is the first to go; what is between the two is for the title row above the Workbench. */
export const ROOM = 95_000

/** What is kept free for each long text that may be cut: the line that says so, and the label over the detail of an option. */
const NOTE_ROOM = 200

/** The most cells the title, and what an item says of itself, take in the open card once the Workbench is short of room. */
const LINE_CELLS = 2000

/** The most characters of a kept answer that are drawn then. */
const ANSWER_LENGTH = 20_000
const CUT_LINE = 'cut here, the Reader shows it whole'
const CUT_ANSWER = '… (cut here, the whole answer is kept and sent)'

/** The props whose text the engine counts as drawn. */
const COUNTED = ['label', 'source', 'text', 'alt', 'href', 'valueText', 'placeholder']

/** How many characters the engine counts in a drawing. */
export function sizeOf(node: RenderNode): number {
  if (typeof node === 'string') return node.length

  const { props = {}, children = [] } = node as Plain
  const own = COUNTED.reduce((sum, name) => sum + (typeof props[name] === 'string' ? props[name].length : 0), 0)

  return children.reduce((sum, child) => sum + sizeOf(child), own)
}

/** The most characters each of several texts of these sizes may take, so that together they fit in `room`: what a small one does not need goes to the others. */
export function shareOf(sizes: readonly number[], room: number): number {
  let left = Math.max(0, room)

  for (const [at, size] of [...sizes].sort((a, b) => a - b).entries()) {
    const share = Math.floor(left / (sizes.length - at))

    if (size > share) return share

    left -= size
  }

  return Infinity
}

/** The start of a text drawn in at most `room` characters; undefined when nothing of it fits. A drawing can hold more characters than its text, as a table does, so the start is cut shorter until its drawing fits. */
async function startIn({ text, redraw }: LongText, room: number): Promise<RenderElement | undefined> {
  let length = text === null ? 0 : room

  while (text !== null && length > 0) {
    const start = startOf(text, length)
    const drawn = start.trim() === '' ? undefined : await redraw(start)
    const size = drawn === undefined ? 0 : sizeOf(drawn)

    if (size <= room) return drawn

    length = Math.floor((Math.min(length, start.length) * room) / size)
  }

  return undefined
}

/** The drawing of each long text by its id, all together in `room`, and the ids of those that were cut to fit. */
export async function fitTexts(texts: readonly LongText[], room: number): Promise<{ texts: ReadonlyMap<string, RenderElement>; cut: ReadonlySet<string> }> {
  const share = shareOf(texts.map(({ drawn }) => sizeOf(drawn)), room - texts.length * NOTE_ROOM)
  const over = texts.filter(({ drawn }) => sizeOf(drawn) > share)
  const starts = await Promise.all(over.map(async one => [one.id, one.cut(await startIn(one, share))] as const))

  return { texts: new Map([...texts.map(({ id, drawn }) => [id, drawn] as const), ...starts]), cut: new Set(over.map(({ id }) => id)) }
}

/** Needs you with the lines of its cards cut: those of a folded card to its width, where they end in any case, and those of the open one, with the answer kept for it, only when they are very long, which they then say. What an answer is kept under and sent as stays. */
export function shortened(view: InboxView): InboxView {
  const { columns } = view
  const open = openedItem(shownItems(view.items, view.drafts), view.focus)?.item
  const line = (text: string, cells: number) => fitted(shownLine(text), cells)
  const isCut = open !== undefined && [open.title, open.meta].some(text => line(text, LINE_CELLS) !== shownLine(text))

  const items = view.items.map(item => {
    if (item !== open) return { ...item, title: line(item.title, columns), meta: line(item.meta, columns), url: item.url === null ? null : line(item.url, columns) }

    return isCut ? { ...item, title: line(item.title, LINE_CELLS), meta: [line(item.meta, LINE_CELLS), CUT_LINE].filter(part => part !== '').join(' · ') } : item
  })

  const drafts = view.drafts.map(draft => {
    if (draft.key !== open?.key) return { ...draft, note: line(draft.note, columns) }

    return draft.note.length <= ANSWER_LENGTH ? draft : { ...draft, note: `${startOf(draft.note, ANSWER_LENGTH)}${CUT_ANSWER}` }
  })

  return { ...view, items, drafts, isCut }
}

/** The long texts drawn in a view, as `drawn` keeps them, each with the stored text of `wanted` it was made from. */
export function longTexts(drawn: ReadonlyMap<string, RenderElement>, wanted: readonly DrawnText[], redraw: (text: DrawnText) => Promise<RenderElement | undefined>, cut: LongText['cut']): LongText[] {
  return [...drawn].map(([id, element]) => {
    const stored = wanted.find(one => one.id === id)

    return { id, drawn: element, text: stored?.text ?? null, redraw: async text => (stored === undefined ? undefined : redraw({ ...stored, text })), cut }
  })
}
