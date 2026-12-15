import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { orTell } from '../errors'
import { withCode } from '../findings/code'
import { refreshLocal } from '../local'
import { syncCounts } from '../pane-titles'
import { goalOf, type NeedsYouView, type Place, WORK_PANE } from '../panes'
import { sha256Hex } from '../records'
import { scopedInbox } from '../scope/inbox'
import { press, refusalOf } from '../seats'
import { repaint } from '../state'
import { type InboxView, drawInbox, openedItem, shownItems } from '../view/inbox'
import { type Shown, firstControl, innerColumns, partOf, textsOf } from '../view/inbox-card'
import { type DrawnText, type Drawing, prepareTexts } from '../view/markdown'
import { type ReaderActions, drawReader, itemColumns } from '../view/reader'
import type { FieldRoom } from '../view/field-rows'
import { type Goal, type Stored, readingOf, storedText } from '../view/reading'
import { sourceTexts } from '../view/source'
import type { ViewKeys } from '../view/tab-bar'
import { chooseDraft, clearDraft, discardDrafts, noteDraft, readDrafts, sendAnswers, toggleDraft } from './answers'
import { readUnfolded, toggleExpanded, turnTo, unfold } from './expanded'
import { OPEN_FAILED, focusOn, isFocusGone, isSourceShown, openAt, openIn, readFocus, toStart, toggleSource } from './focus'
import { readQuestions } from './questions'
import { inTabOrder } from './sections'
import { hydrateSeen, markSeen } from './seen'
import { forgetTyped, noteTyped, typedIn } from './typed'
import { sendYolo } from './yolo'

/** Sends the drafts of the shown work, with `isYolo` handing the rest of it to the agent. The drafts of other work stay. */
async function send($: EngineInterface, isYolo: boolean) {
  await hydrateSeen($)

  const items = await scopedInbox($, await readQuestions($))

  await (isYolo ? sendYolo($, items) : sendAnswers($, items))
}

/** Drops the drafts that the cards of the shown work show; every other draft stays, that of an item held here too, whose card shows none. */
async function discardShown($: EngineInterface) {
  const items = await scopedInbox($, await readQuestions($))

  await discardDrafts($, items.filter(item => item.held === undefined))
}

/** Sends as `send` does and shows what is left, which a failed send changes too. */
async function sendAndShow($: EngineInterface, isYolo: boolean) {
  await orTell($, 'Your answers were not sent', send($, isYolo))
  await orTell($, 'The tab could not refresh', refreshLocal($))
  await syncCounts($)
}

/** Puts a notice away, on the tab and in its count; it is gone from both even when that cannot be kept for the next load. */
async function putAway($: EngineInterface, { item }: Shown) {
  await orTell($, 'The notice will come back after a reload', markSeen($, item.key))
  repaint($)
  await syncCounts($)
}

/** Opens the Reader on an item. When it does not open, the person is told why and stays where they are, and the text of a plan unfolds in its card there, so that it can be read all the same. */
async function readIn($: EngineInterface, { item, card }: Shown) {
  await orTell($, OPEN_FAILED, focusOn($, card))

  const refusal = await refusalOf($, 'reader')

  if (refusal === null) return

  $.ui.toast(`The Reader was not opened: ${refusal}`)

  if (item.approves !== undefined) await orTell($, 'The text could not be unfolded', unfold($, card))
}

/** The keys of the full views in a place. The Reader opens on the item whose card is open, when one is. */
export function viewKeys($: EngineInterface, place: Place, hasKeyboard: boolean, opened?: Shown): ViewKeys {
  return {
    place,
    hasKeyboard,
    go: key => {
      const goal = goalOf(key, place)

      return goal === 'reader' && opened !== undefined ? readIn($, opened) : press($, goal)
    },
  }
}

/** Goes to a heading of the open item, in the part it is in; the window gets there once that part is drawn. Rejects with the engine's reason when it does not move. */
async function jumpTo($: EngineInterface, { card }: Shown, { part, key }: Goal) {
  await turnTo($, card, part)

  const { deny } = await $.ui.scroll({ in: WORK_PANE, to: { key }, block: 'start' })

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

/** What the controls of a view that draws Needs you do. Each tells the person itself when it fails, and only a press that opens the pane is waited for. In the Reader an item is opened to be read, so the ring stays on its title, and another text of it is read from its start. */
export function actionsOn($: EngineInterface, view: NeedsYouView, shown: readonly Shown[], opened: Shown | undefined): ReaderActions {
  const onItem = (one: Shown, change: () => Promise<void>) => void changeItem($, one, change)
  const onAnswer = (one: Shown, change: () => Promise<void>) => (one.item.held !== undefined ? undefined : onItem(one, change))
  const onText = (one: Shown, change: () => Promise<void>) => onItem(one, () => change().then(() => toStart($, view)))

  return {
    open: one => void openAt($, view, one, view === 'reader' ? `open-${one.id}` : firstControl(one)),
    move: step => {
      const next = opened === undefined ? undefined : shown[shown.indexOf(opened) + step]

      if (next !== undefined) void openAt($, view, next, `open-${next.id}`)
    },
    write: () => {
      if (opened !== undefined) void openAt($, view, opened, `answer-${opened.id}`)
    },
    choose: (one, option) => onAnswer(one, () => (one.item.isMulti === true ? toggleDraft($, one.item.key, option) : chooseDraft($, one.item.key, option))),
    type: (one, text, room) => (one.item.held !== undefined ? undefined : noteTyped($, one.card, text, room)),
    note: (one, text) => {
      forgetTyped($, one.card)
      onAnswer(one, () => noteDraft($, one.item.key, text))
    },
    undo: one => onAnswer(one, () => clearDraft($, one.item.key)),
    toggle: one => onItem(one, () => toggleExpanded($, one.card)),
    read: one => readIn($, one),
    turn: (one, part) => onText(one, () => turnTo($, one.card, part)),
    source: one => onText(one, () => toggleSource($, one.card)),
    jump: (one, goal) => void orTell($, 'The heading could not be shown', jumpTo($, one, goal)),
    send: () => void sendAndShow($, false),
    yolo: () => void sendAndShow($, true),
    discard: () => void orTell($, 'Your answers were not discarded', discardShown($)),
    seen: one => void putAway($, one),
  }
}

/** What is known of the stored text of an open plan; null for any other item. */
async function storedOf({ item }: Shown): Promise<Stored | null> {
  return item.approves === undefined ? null : storedText(item.approves, await sha256Hex(item.body))
}

/** What a view that draws Needs you shows: the view of the tab but for the texts of the open item, its items with the one that is open, the keys of the cards, those without an answer first, and the controls. */
export type Scene = { view: Omit<InboxView, 'texts' | 'isExact' | 'isCut'>; shown: readonly Shown[]; opened: Shown | undefined; keys: readonly string[]; actions: ReaderActions }

/** Reads what waits and what is drafted, unfolded and in focus, for a view that draws Needs you in this room. */
export async function readScene($: EngineInterface, view: NeedsYouView, { columns, bodyRows }: FieldRoom): Promise<Scene> {
  const book = await readQuestions($)
  const drafts = await readDrafts($)

  await hydrateSeen($)

  const items = inTabOrder(await scopedInbox($, book))
  const unfolded = await readUnfolded($)
  const shown = shownItems(items, drafts)
  const keys = waitingFirst(shown)
  const focus = await readFocus($, keys)
  const opened = openedItem(shown, focus)

  return { view: { items, drafts, focus, unfolded, typed: opened === undefined ? '' : typedIn(opened.card), columns, bodyRows, isReading: view === 'reader' }, shown, opened, keys, actions: actionsOn($, view, shown, opened) }
}

/** Texts drawn as Markdown or, with `isSource`, as they are stored. */
export async function textsAs($: EngineInterface, drawing: Drawing, texts: readonly DrawnText[], isSource: boolean): Promise<ReadonlyMap<string, RenderElement>> {
  return isSource ? sourceTexts(drawing.elements, texts) : prepareTexts($, drawing, texts)
}

/** The wanted texts of an item drawn as Markdown or, with `isSource`, as they are stored, with its code under them. */
async function drawnTexts($: EngineInterface, drawing: Drawing, { id, item }: Shown, wanted: readonly DrawnText[], isSource: boolean): Promise<ReadonlyMap<string, RenderElement>> {
  return withCode($, drawing.elements, id, item, await textsAs($, drawing, wanted, isSource))
}

/** The tab's view of a scene, finished: with the texts of the open item drawn as Markdown or, with `isSource`, as they are stored, and whether an approval is for its stored text; with no item open, the texts are none. Answers the texts it drew, as they are stored, and what is known of the stored text of the open plan, which is checked while it is folded, since the card offers the approval of it all the same. */
export async function finishedView($: EngineInterface, e: RenderInput<'Pane'>, { view, opened }: Scene, isSource: boolean): Promise<{ view: InboxView; stored: Stored | null; wanted: readonly DrawnText[] }> {
  if (opened === undefined) return { view: { ...view, texts: new Map(), isExact: true, isCut: false }, stored: null, wanted: [] }

  const wanted = textsOf(opened, { unfolded: view.unfolded, columns: innerColumns(view.columns), isReading: view.isReading })
  const texts = await drawnTexts($, { surface: e.surface, elements: $.ui.resolve(e) }, opened, wanted, isSource)
  const stored = await storedOf(opened)

  return { view: { ...view, texts, isExact: stored?.isApproved ?? true, isCut: false }, stored, wanted }
}

/** Draws the cards of the tab, with the texts of the open one. */
async function drawCards($: EngineInterface, e: RenderInput<'Pane'>, scene: Scene, keys: ViewKeys, bar: RenderElement | null): Promise<RenderElement> {
  const { view } = await finishedView($, e, scene, false)

  return drawInbox($.ui.resolve(e), view, scene.actions, keys, bar)
}

/** Draws the Reader at the full seat, with the texts of the open item as Markdown or as they are stored. */
async function drawFull($: EngineInterface, e: RenderInput<'Pane'>, { view, shown, opened, actions }: Scene & { opened: Shown }, keys: ViewKeys): Promise<RenderElement> {
  const elements = $.ui.resolve(e)
  const isSource = await isSourceShown($, opened.card)
  const stored = await storedOf(opened)
  const look = { columns: itemColumns(view.columns), isSource, stored }
  const { reading, texts: wanted } = readingOf(opened, partOf(opened, view), look)
  const texts = await drawnTexts($, { surface: e.surface, elements }, opened, wanted, isSource)

  return drawReader(elements, { ...view, shown, opened, texts, reading, scroll: e.props.scroll }, actions, keys)
}

/** Draws Needs you as the tab, under its `bar`, or as the Reader, which has none: reads what waits and what is drafted, unfolded and in focus, and has the texts of the open item drawn, and only of that one. A Reader that did not get the whole window draws the cards of the tab. One whose item is gone goes to the start of the item that took its place. */
export async function drawNeedsYou($: EngineInterface, e: RenderInput<'Pane'>, place: Place, bar: RenderElement | null): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard, placement, scroll } = e.props
  const view = place.seat === 'reader' ? 'reader' : 'inbox'
  const scene = await readScene($, view, { columns, bodyRows: scroll.bodyRows })
  const { opened, keys } = scene
  const controls = viewKeys($, place, hasKeyboard, opened)

  if (opened === undefined) return drawCards($, e, scene, controls, bar)

  if (view === 'reader' && (await isFocusGone($, keys))) void orTell($, OPEN_FAILED, openIn($, view, opened.card))

  return view === 'reader' && placement === 'full' ? drawFull($, e, { ...scene, opened }, controls) : drawCards($, e, scene, controls, bar)
}
