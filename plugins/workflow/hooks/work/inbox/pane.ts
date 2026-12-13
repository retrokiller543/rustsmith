import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf, orTell } from '../errors'
import { withCode } from '../findings/code'
import { refreshLocal } from '../local'
import { syncTitles } from '../pane-titles'
import { type DockedPane, INBOX_PANE, type NeedsYouPane, needsYouPane, READER_PANE } from '../panes'
import { sha256Hex } from '../records'
import { openSeat, placed, readFrom } from '../seats'
import { repaint } from '../state'
import { type InboxView, drawInbox, openedItem, shownItems } from '../view/inbox'
import { type Shown, firstControl, innerColumns, partOf, textsOf } from '../view/inbox-card'
import { type DrawnText, type Drawing, prepareTexts } from '../view/markdown'
import { type ReaderActions, drawReader, itemColumns } from '../view/reader'
import { type Goal, type Stored, readingOf, storedText } from '../view/reading'
import { sourceTexts } from '../view/source'
import { chooseDraft, clearDraft, discardDrafts, noteDraft, readDrafts, sendAnswers, toggleDraft } from './answers'
import { collectInbox } from './collect'
import { readUnfolded, toggleExpanded, turnTo, unfold } from './expanded'
import { OPEN_FAILED, focusOn, isFocusGone, isSourceShown, openAt, openIn, readFocus, toStart, toggleSource } from './focus'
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

/** The docked tab a full seat opened from `pane` goes back to: the Needs you tab when `pane` is that, else the one the full seat that `pane` is goes back to. */
function fromOf($: EngineInterface, pane: NeedsYouPane): Promise<DockedPane> | DockedPane {
  return pane === INBOX_PANE ? INBOX_PANE : readFrom($)
}

/** Opens the full seat `seat` from the pane `pane`, which goes back to the docked tab the seat came from. Rejects with the engine's reason when it is not placed, or when the kept state cannot be read. */
async function openFrom($: EngineInterface, seat: 'reader' | 'workbench', pane: NeedsYouPane) {
  await placed(openSeat($, seat, await fromOf($, pane)))
}

/** Opens the Reader on an item, from the pane `pane`; Escape in it goes back to the docked tab it came from, which is kept when it opens from the Workbench. When it does not open, the person is told why and stays where they are, on the tab in place of a Reader that was open already, and the text of a plan unfolds in its card there, so that it can be read all the same. */
async function readIn($: EngineInterface, pane: NeedsYouPane, { item, card }: Shown) {
  await orTell($, OPEN_FAILED, focusOn($, card))

  const refusal = await openFrom($, 'reader', pane).then(() => null, messageOf)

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
    wide: () => void orTell($, 'The Workbench could not be opened', openFrom($, 'workbench', pane)),
  }
}

/** What is known of the stored text of an open plan; null for any other item. */
async function storedOf({ item }: Shown): Promise<Stored | null> {
  return item.approves === undefined ? null : storedText(item.approves, await sha256Hex(item.body))
}

/** What a pane that draws Needs you shows: the view of the tab but for the texts of the open item, its items with the one that is open, the keys of the cards, those without an answer first, and the controls. */
export type Scene = { view: Omit<InboxView, 'texts' | 'isExact'>; shown: readonly Shown[]; opened: Shown | undefined; keys: readonly string[]; actions: ReaderActions }

/** The room a pane gives Needs you: its columns, whether it has the keyboard, and whether the Reader can be asked for as a full seat from it; the Workbench can be asked for wherever it has the keyboard. */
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

/** The wanted texts of an item drawn as Markdown or, with `isSource`, as they are stored, with its code under them. */
async function drawnTexts($: EngineInterface, drawing: Drawing, { id, item }: Shown, wanted: readonly DrawnText[], isSource: boolean): Promise<ReadonlyMap<string, RenderElement>> {
  const drawn = isSource ? sourceTexts(drawing.elements, wanted) : await prepareTexts($, drawing, wanted)

  return withCode($, drawing.elements, id, item, drawn)
}

/** The tab's view of a scene, finished: with the texts of the open item drawn as Markdown or, with `isSource`, as they are stored, and whether an approval is for its stored text; with no item open, the texts are none. Answers what is known of the stored text of the open plan too, which is checked while it is folded, since the card offers the approval of it all the same. */
export async function finishedView($: EngineInterface, e: RenderInput<'Pane'>, { view, opened }: Scene, isSource: boolean): Promise<{ view: InboxView; stored: Stored | null }> {
  if (opened === undefined) return { view: { ...view, texts: new Map(), isExact: true }, stored: null }

  const wanted = textsOf(opened, { unfolded: view.unfolded, columns: innerColumns(view.columns), isReading: view.isReading })
  const texts = await drawnTexts($, { surface: e.surface, elements: $.ui.resolve(e) }, opened, wanted, isSource)
  const stored = await storedOf(opened)

  return { view: { ...view, texts, isExact: stored?.isApproved ?? true }, stored }
}

/** Draws the cards of the tab, with the texts of the open one. */
async function drawCards($: EngineInterface, e: RenderInput<'Pane'>, scene: Scene): Promise<RenderElement> {
  const { view } = await finishedView($, e, scene, false)

  return drawInbox($.ui.resolve(e), view, scene.actions)
}

/** Draws the Reader in a full seat, with the texts of the open item as Markdown or as they are stored. */
async function drawFull($: EngineInterface, e: RenderInput<'Pane'>, { view, shown, opened, actions }: Scene & { opened: Shown }): Promise<RenderElement> {
  const elements = $.ui.resolve(e)
  const isSource = await isSourceShown($, opened.card)
  const stored = await storedOf(opened)
  const look = { columns: itemColumns(view.columns), isSource, stored }
  const { reading, texts: wanted } = readingOf(opened, partOf(opened, view), look)
  const texts = await drawnTexts($, { surface: e.surface, elements }, opened, wanted, isSource)

  return drawReader(elements, { ...view, shown, opened, texts, reading, scroll: e.props.scroll }, actions)
}

/** Draws Needs you in the docked pane or in the Reader: reads what waits and what is drafted, unfolded and in focus, and has the texts of the open item drawn, and only of that one. A Reader in another seat than the full one draws the cards of the tab. One whose item is gone goes to the start of the item that took its place. */
export async function drawInboxPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard, placement } = e.props
  const pane = needsYouPane(e.requestId)
  const isReading = pane === READER_PANE
  const scene = await readScene($, pane, { columns, hasKeyboard, canSeatFull: !isReading || placement === 'dock' })
  const { opened, keys } = scene

  if (opened === undefined) return drawCards($, e, scene)

  if (isReading && (await isFocusGone($, keys))) void orTell($, OPEN_FAILED, openIn($, pane, opened.card))

  return isReading && placement === 'full' ? drawFull($, e, { ...scene, opened }) : drawCards($, e, scene)
}
