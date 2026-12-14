import type { RenderElement, RenderNode } from 'claude-code'

import { fitted } from '../view/cells'
import { type InboxView, openedItem, shownItems } from '../view/inbox'
import type { DrawnText } from '../view/markdown'
import { shownLine, startOf } from '../view/plan-text'

/** A long text of the Workbench: the id its drawing is kept under, that drawing, the stored text it was made from, which is null for code, and how another text is drawn in its place. */
export type LongText = { id: string; drawn: RenderElement; text: string | null; redraw: (text: string) => Promise<RenderElement | undefined>; cut: (drawn: RenderElement | undefined) => RenderElement }

/** An element as plain data: what it draws is in its children and some of its props. */
type Plain = { type: string; props?: Readonly<Record<string, unknown>>; children?: readonly RenderNode[] }

/** How many characters the Workbench draws. The engine draws the first 100,000 of a pane in the order they are written, so the bar that sends the answers is the first to go; what is between the two is for the title row above the Workbench, which is as wide as the pane at most. */
export const ROOM = 95_000

/** What a node takes of `ROOM` at least. The engine refuses a pane of more than 20,000 nodes and then draws nothing of it; this keeps the Workbench to 19,000. */
const NODE_ROOM = 5

/** The most cells the title, and what an item says of itself, take in the open card once the Workbench is short of room. */
const LINE_CELLS = 2000

/** The most characters of a kept answer that are drawn then. */
const ANSWER_LENGTH = 20_000
const CUT_LINE = 'cut here, the Reader shows it whole'
const CUT_ANSWER = '… (cut here, the whole answer is kept and sent)'

/** What the engine says of a bar without an end and without a figure, `running`, with room to spare. */
const RUNNING_LENGTH = 8
/** A character the engine percent-encodes in an address. */
const ENCODED = /[^\x00-\x7F]/gu

/** How long a prop is when it is a text; zero for any other. */
function lengthOf(prop: unknown): number {
  return typeof prop === 'string' ? prop.length : 0
}

/** How long an address is once the engine has percent-encoded it. */
function encodedLength(href: unknown): number {
  return typeof href === 'string' ? href.replace(ENCODED, char => '%00'.repeat(new TextEncoder().encode(char).length)).length : 0
}

/** How many characters the engine counts in the props of an element, as measured with its own report, `<n> characters of text are drawn up to the first <m>`. A `Box` counts its key, which nothing else does, and a `Link` its address beside its text. An element that neither the plugin nor prismantis draws in a terminal counts all it holds, which is never too few. */
function propsSize({ type, props = {} }: Plain): number {
  switch (type) {
    case 'Text':
      return 0
    case 'Box':
      return lengthOf(props.key)
    case 'Button':
      return lengthOf(props.label)
    case 'Link':
      return encodedLength(props.href) + lengthOf(props.label)
    case 'Code':
      return lengthOf(props.source)
    case 'Image':
      return lengthOf(props.alt)
    case 'Input':
      return lengthOf(props.label) + lengthOf(props.placeholder) + lengthOf(props.submitLabel)
    case 'Progress':
      return lengthOf(props.label) + (lengthOf(props.valueText) || RUNNING_LENGTH)
    case 'Markdown':
      return lengthOf(props.text) + (props.pressableLinks === undefined ? 0 : JSON.stringify(props.pressableLinks).length)
    default:
      return JSON.stringify(props).length
  }
}

/** How many characters the engine counts in a drawing, or more, never fewer. */
export function sizeOf(node: RenderNode): number {
  if (typeof node === 'string') return node.length

  return ((node as Plain).children ?? []).reduce((sum, child) => sum + sizeOf(child), propsSize(node as Plain))
}

/** How many nodes the engine counts in a drawing: each element and each text in one. */
function nodesOf(node: RenderNode): number {
  return typeof node === 'string' ? 1 : ((node as Plain).children ?? []).reduce((sum, child) => sum + nodesOf(child), 1)
}

/** How much of `ROOM` a drawing takes: its characters, or its nodes when there are many for what they say, as in a list or a table. Drawings that fit in `ROOM` together are within both limits of the engine. */
export function roomOf(node: RenderNode): number {
  return Math.max(sizeOf(node), nodesOf(node) * NODE_ROOM)
}

/** The most room each of several texts of these sizes may take, so that together they fit in `room`: what a small one does not need goes to the others. */
export function shareOf(sizes: readonly number[], room: number): number {
  let left = Math.max(0, room)

  for (const [at, size] of [...sizes].sort((a, b) => a - b).entries()) {
    const share = Math.floor(left / (sizes.length - at))

    if (size > share) return share

    left -= size
  }

  return Infinity
}

/** The start of a text drawn in at most `room`; undefined when nothing of it fits. A drawing can take more room than its text has characters, as a table does, so the start is cut shorter until its drawing fits. */
async function startIn({ text, redraw }: LongText, room: number): Promise<RenderElement | undefined> {
  let length = text === null ? 0 : room

  while (text !== null && length > 0) {
    const start = startOf(text, length)
    const drawn = start.trim() === '' ? undefined : await redraw(start)
    const size = drawn === undefined ? 0 : roomOf(drawn)

    if (size <= room) return drawn

    length = Math.floor((Math.min(length, start.length) * room) / size)
  }

  return undefined
}

/** The drawing of each long text by its id, all together in `room` but for the lines that say one is cut, and the ids of those that were cut to fit. */
export async function fitTexts(texts: readonly LongText[], room: number): Promise<{ texts: ReadonlyMap<string, RenderElement>; cut: ReadonlySet<string> }> {
  const share = shareOf(texts.map(({ drawn }) => roomOf(drawn)), room)
  const over = texts.filter(({ drawn }) => roomOf(drawn) > share)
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
