import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf, orTell } from '../errors'
import { withCode } from '../findings/code'
import { refreshLocal } from '../local'
import { syncTitles } from '../pane-titles'
import { INBOX_PANE, type NeedsYouPane, needsYouPane, READER_PANE, WORKBENCH_PANE } from '../panes'
import { sha256Hex } from '../records'
import { openSeat, placed } from '../seats'
import { repaint } from '../state'
import { type InboxView, drawInbox, openedItem, shownItems } from '../view/inbox'
import { type Shown, firstControl, innerColumns, partOf, textsOf } from '../view/inbox-card'
import { type Drawing, prepareTexts } from '../view/markdown'
import { type ReaderActions, drawReader, itemColumns } from '../view/reader'
import { type Goal, type Stored, readingOf, storedText } from '../view/reading'
import { sourceTexts } from '../view/source'
import { chooseDraft, clearDraft, discardDrafts, noteDraft, readDrafts, sendAnswers, toggleDraft } from './answers'
import { collectInbox } from './collect'
import { readUnfolded, toggleExpanded, turnTo, unfold } from './expanded'
import { OPEN_FAILED, focusOn, isFocusGone, openIn, readFocus, readSource, toStart, toggleSource } from './focus'
import { readQuestions } from './questions'
import { inTabOrder } from './sections'
import { hydrateSeen, markSeen } from './seen'
import { sendYolo } from './yolo'

/** Sends the drafts, with `isYolo` handing the rest to the agent. */
async function send($: EngineInterface, isYolo: boolean) {
  await hydrateSeen($)

  const items = collectInbox(await readQuestions($))

  await (isYolo ? sendYolo($, items) : sendAnswers($, items))
}

/** Sends as `send` does and shows what is left, which a failed send changes too. */
async function sendAndShow($: EngineInterface, isYolo: boolean) {
  await orTell($, 'Your answers were not sent', send($, isYolo))
  await orTell($, 'The tab could not refresh', refreshLocal($))
  await syncTitles($)
}

/** Puts a notice away, on the tab and in the count of its title; it is gone from both even when that cannot be kept for the next load. */
async function putAway($: EngineInterface, { item }: Shown) {
  await orTell($, 'The notice will come back after a reload', markSeen($, item.key))
  repaint($)
  await syncTitles($)
}

/** Moves the focus ring of a pane. It only follows what the person did, which stands without it, so a ring the engine does not move is no failure. */
async function ringTo($: EngineInterface, pane: NeedsYouPane, key: string) {
  await $.ui.focus({ requestId: pane, key }).catch(() => undefined)
}

/** Opens an item in a pane and puts the ring on an element of it. */
async function openAt($: EngineInterface, pane: NeedsYouPane, { card }: Shown, element: string) {
  await orTell($, OPEN_FAILED, openIn($, pane, card))
  await ringTo($, pane, element)
}

/** Opens the Reader on an item, from the pane `pane`. From the Workbench it takes the Workbench's place, and Escape leads back to it. When it does not open, the person is told why and stays where they are, on the tab in place of a Reader that was open already, and the text of a plan unfolds in its card there, so that it can be read all the same. */
async function readIn($: EngineInterface, pane: NeedsYouPane, { item, card }: Shown) {
  await orTell($, OPEN_FAILED, focusOn($, card))

  const refusal = await placed(openSeat($, 'reader', INBOX_PANE, pane === WORKBENCH_PANE ? 'workbench' : 'dock')).then(() => null, messageOf)

  if (refusal === null) return toStart($, READER_PANE)

  $.ui.toast(`The Reader was not opened: ${refusal}`)

  if (item.approves !== undefined) await orTell($, 'The text could not be unfolded', unfold($, card))

  if (pane === READER_PANE) await orTell($, 'The tab could not be shown', placed(openSeat($, 'dock', INBOX_PANE)))
}

/** Goes to a heading of the open item, in the part it is in; the window gets there once that part is drawn. Rejects with the engine's reason when it does not move. */
async function jumpTo($: EngineInterface, pane: NeedsYouPane, { card }: Shown, { part, key }: Goal) {
  await turnTo($, card, part)

  const { deny } = await $.ui.scroll({ in: pane, to: { key }, block: 'start' })

  if (deny !== undefined) throw new Error(deny)
}

/** Changes what is kept of an item, which gets the focus first so its card stays open. The focus is only how the tab looks, so the change is made whatever becomes of it. */
async function changeItem($: EngineInterface, { card }: Shown, change: () => Promise<void>) {
  await focusOn($, card).catch(() => undefined)
  await orTell($, 'Your change was not kept', change())
}

/** The keys of the cards, those without an answer first: the first one is open while nothing has the focus. */
function waitingFirst(shown: readonly Shown[]): string[] {
  const waits = (one: Shown) => one.draft === undefined

  return [...shown.filter(waits), ...shown.filter(one => !waits(one))].map(({ card }) => card)
}

/** What the controls of a pane that draws Needs you do. Nothing waits for them, so each tells the person itself when it fails. In the Reader an item is opened to be read, so the ring stays on its title, and another text of it is read from its start. */
export function actionsOn($: EngineInterface, pane: NeedsYouPane, shown: readonly Shown[], opened: Shown | undefined): ReaderActions {
  const onItem = (one: Shown, change: () => Promise<void>) => void changeItem($, one, change)
  const onText = (one: Shown, change: () => Promise<void>) => onItem(one, () => change().then(() => toStart($, pane)))

  return {
    open: one => void openAt($, pane, one, pane === READER_PANE ? `open-${one.id}` : firstControl(one)),
    move: step => {
      const next = opened === undefined ? undefined : shown[shown.indexOf(opened) + step]

      if (next !== undefined) void openAt($, pane, next, `open-${next.id}`)
    },
    write: () => {
      if (opened !== undefined) void openAt($, pane, opened, `answer-${opened.id}`)
    },
    choose: (one, option) => onItem(one, () => (one.item.isMulti === true ? toggleDraft($, one.item.key, option) : chooseDraft($, one.item.key, option))),
    note: (one, text) => onItem(one, () => noteDraft($, one.item.key, text)),
    undo: one => onItem(one, () => clearDraft($, one.item.key)),
    toggle: one => onItem(one, () => toggleExpanded($, one.card)),
    read: one => void readIn($, pane, one),
    turn: (one, part) => onText(one, () => turnTo($, one.card, part)),
    source: one => onText(one, () => toggleSource($, one.card)),
    jump: (one, goal) => void orTell($, 'The heading could not be shown', jumpTo($, pane, one, goal)),
    send: () => void sendAndShow($, false),
    yolo: () => void sendAndShow($, true),
    discard: () => void orTell($, 'Your answers were not discarded', discardDrafts($)),
    seen: one => void putAway($, one),
    wide: () => void orTell($, 'The Workbench could not be opened', placed(openSeat($, 'workbench', INBOX_PANE))),
  }
}

/** What is known of the stored text of an open plan; null for any other item. */
async function storedOf({ item }: Shown): Promise<Stored | null> {
  return item.approves === undefined ? null : storedText(item.approves, await sha256Hex(item.body))
}

/** What a pane that draws Needs you shows: the view of the tab but for the texts of the open item, its items with the one that is open, the keys of the cards, those without an answer first, and the controls. */
export type Scene = { view: Omit<InboxView, 'texts' | 'isExact'>; shown: readonly Shown[]; opened: Shown | undefined; keys: readonly string[]; actions: ReaderActions }

/** The room a pane gives Needs you: its columns, whether it has the keyboard, and whether a full seat can be asked for from it. */
export type Room = { columns: number; hasKeyboard: boolean; canSeatFull: boolean }

/** Reads what waits and what is drafted, unfolded and in focus, for a pane that draws Needs you in `room`. */
export async function readScene($: EngineInterface, pane: NeedsYouPane, { columns, hasKeyboard, canSeatFull }: Room): Promise<Scene> {
  const isReading = pane === READER_PANE
  const book = await readQuestions($)
  const drafts = await readDrafts($)

  await hydrateSeen($)

  const items = inTabOrder(collectInbox(book))
  const unfolded = await readUnfolded($)
  const shown = shownItems(items, drafts)
  const keys = waitingFirst(shown)
  const focus = await readFocus($, keys)
  const opened = openedItem(shown, focus)

  return { view: { items, drafts, focus, unfolded, columns, hasKeyboard, isReading, canSeatFull }, shown, opened, keys, actions: actionsOn($, pane, shown, opened) }
}

/** The texts of the open item, drawn as Markdown or, with `isSource`, as they are stored, with its code under it, and what is known of its stored text. */
export async function cardTexts($: EngineInterface, drawing: Drawing, { view, opened }: { view: Scene['view']; opened: Shown }, isSource: boolean): Promise<{ texts: ReadonlyMap<string, RenderElement>; stored: Stored | null }> {
  const wanted = textsOf(opened, { unfolded: view.unfolded, columns: innerColumns(view.columns), isReading: view.isReading })
  const drawn = isSource ? sourceTexts(drawing.elements, wanted) : await prepareTexts($, drawing, wanted)

  return { texts: await withCode($, drawing.elements, opened.id, opened.item, drawn), stored: await storedOf(opened) }
}

/** Draws the cards of the tab, with the texts of the open one. The stored text of an open plan is checked while it is folded too, since the card offers the approval of it all the same. */
async function drawCards($: EngineInterface, e: RenderInput<'Pane'>, scene: Scene & { opened: Shown }): Promise<RenderElement> {
  const { texts, stored } = await cardTexts($, { surface: e.surface, elements: $.ui.resolve(e) }, scene, false)

  return drawInbox($.ui.resolve(e), { ...scene.view, texts, isExact: stored?.isApproved ?? true }, scene.actions)
}

/** Draws the Reader in a full seat, with the texts of the open item as Markdown or as they are stored. */
async function drawFull($: EngineInterface, e: RenderInput<'Pane'>, { view, shown, opened, actions }: Scene & { opened: Shown }): Promise<RenderElement> {
  const elements = $.ui.resolve(e)
  const isSource = (await readSource($)).includes(opened.card)
  const stored = await storedOf(opened)
  const look = { columns: itemColumns(view.columns), isSource, stored }
  const { reading, texts: wanted } = readingOf(opened, partOf(opened, view), look)
  const drawn = isSource ? sourceTexts(elements, wanted) : await prepareTexts($, { surface: e.surface, elements }, wanted)
  const texts = await withCode($, elements, opened.id, opened.item, drawn)

  return drawReader(elements, { ...view, shown, opened, texts, reading, scroll: e.props.scroll }, actions)
}

/** Draws Needs you in the docked pane or in the Reader: reads what waits and what is drafted, unfolded and in focus, and has the texts of the open item drawn, and only of that one. A Reader in another seat than the full one draws the cards of the tab. One whose item is gone goes to the start of the item that took its place. */
export async function drawInboxPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard, placement } = e.props
  const pane = needsYouPane(e.requestId)
  const isReading = pane === READER_PANE
  const scene = await readScene($, pane, { columns, hasKeyboard, canSeatFull: !isReading || placement === 'dock' })
  const { opened, keys, view, actions } = scene

  if (opened === undefined) return drawInbox($.ui.resolve(e), { ...view, texts: new Map(), isExact: true }, actions)

  if (isReading && (await isFocusGone($, keys))) void orTell($, OPEN_FAILED, openIn($, pane, opened.card))

  const full = { ...scene, opened }

  return isReading && placement === 'full' ? drawFull($, e, full) : drawCards($, e, full)
}
