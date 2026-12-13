import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf } from '../errors'
import { refreshLocal } from '../local'
import { syncTitles } from '../pane-titles'
import { INBOX_PANE } from '../panes'
import { repaint } from '../state'
import { type InboxActions, drawInbox, openedItem, shownItems } from '../view/inbox'
import { type Shown, firstControl, textsOf } from '../view/inbox-card'
import { prepareTexts } from '../view/markdown'
import { chooseDraft, clearDraft, discardDrafts, noteDraft, readDrafts, sendAnswers, toggleDraft } from './answers'
import { collectInbox, type InboxItem } from './collect'
import { readUnfolded, toggleExpanded, turnTo } from './expanded'
import { focusOn, readFocus } from './focus'
import { readQuestions } from './questions'
import { inTabOrder } from './sections'
import { hydrateSeen, markSeen } from './seen'
import { sendYolo } from './yolo'

/** Waits for what a control of the tab started, which nothing else does: a failure is told to the person, who would see nothing happen. */
async function orTell($: EngineInterface, problem: string, work: Promise<unknown>) {
  await work.catch((error: unknown) => $.ui.toast(`${problem}: ${messageOf(error)}`))
}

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
async function putAway($: EngineInterface, item: InboxItem) {
  await orTell($, 'The notice will come back after a reload', markSeen($, item.key))
  repaint($)
  await syncTitles($)
}

/** Moves the focus ring. It only follows what the person did, which stands without it, so a ring the engine does not move is no failure. */
async function ringTo($: EngineInterface, key: string) {
  await $.ui.focus({ requestId: INBOX_PANE, key }).catch(() => undefined)
}

/** Opens an item and puts the ring on an element of it. */
async function openAt($: EngineInterface, { item }: Shown, element: string) {
  await orTell($, 'The card could not be opened', focusOn($, item.key))
  await ringTo($, element)
}

/** Changes what is kept of an item, which gets the focus first so its card stays open. The focus is only how the tab looks, so the change is made whatever becomes of it. */
async function changeItem($: EngineInterface, { key }: InboxItem, change: () => Promise<void>) {
  await focusOn($, key).catch(() => undefined)
  await orTell($, 'Your change was not kept', change())
}

/** The keys of the items, those without an answer first: the first one is open while nothing has the focus. */
function waitingFirst(shown: readonly Shown[]): string[] {
  const waits = (one: Shown) => one.draft === undefined

  return [...shown.filter(waits), ...shown.filter(one => !waits(one))].map(({ item }) => item.key)
}

/** The next or previous item with another key: items that share one are open as one, so a step between them would go nowhere. */
function neighbour(shown: readonly Shown[], opened: Shown, step: 1 | -1): Shown | undefined {
  const at = shown.indexOf(opened)
  const ahead = step === 1 ? shown.slice(at + 1) : shown.slice(0, at).reverse()
  const next = ahead.find(({ item }) => item.key !== opened.item.key)

  return next === undefined ? undefined : openedItem(shown, next.item.key)
}

/** What the controls of the tab do. Nothing waits for them, so each tells the person itself when it fails. */
export function actionsOn($: EngineInterface, shown: readonly Shown[], opened: Shown | undefined): InboxActions {
  const onItem = (item: InboxItem, change: () => Promise<void>) => void changeItem($, item, change)

  return {
    open: item => {
      const one = shown.find(other => other.item.key === item.key)

      if (one !== undefined) void openAt($, one, firstControl(one.item, one.id))
    },
    move: step => {
      const next = opened === undefined ? undefined : neighbour(shown, opened, step)

      if (next !== undefined) void openAt($, next, `open-${next.id}`)
    },
    write: () => {
      if (opened !== undefined) void openAt($, opened, `answer-${opened.id}`)
    },
    choose: (item, option) => onItem(item, () => (item.isMulti === true ? toggleDraft($, item.key, option) : chooseDraft($, item.key, option))),
    note: (item, text) => onItem(item, () => noteDraft($, item.key, text)),
    undo: item => onItem(item, () => clearDraft($, item.key)),
    toggle: item => onItem(item, () => toggleExpanded($, item.key)),
    turn: (item, part) => onItem(item, () => turnTo($, item.key, part)),
    send: () => void sendAndShow($, false),
    yolo: () => void sendAndShow($, true),
    discard: () => void orTell($, 'Your answers were not discarded', discardDrafts($)),
    seen: item => void putAway($, item),
  }
}

/** Draws the Needs you pane: reads what waits and what is drafted, unfolded and in focus, has the texts of the open item drawn, and only of that one. */
export async function drawInboxPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const book = await readQuestions($)
  const drafts = await readDrafts($)

  await hydrateSeen($)

  const items = inTabOrder(collectInbox(book))
  const unfolded = await readUnfolded($)
  const shown = shownItems(items, drafts)
  const focus = await readFocus($, waitingFirst(shown))
  const opened = openedItem(shown, focus)
  const columns = e.props.bodyColumns
  const elements = $.ui.resolve(e)
  const texts = await prepareTexts($, { surface: e.surface, elements }, opened === undefined ? [] : textsOf(opened, { unfolded, columns }))

  return drawInbox(elements, { items, drafts, focus, unfolded, texts, columns, hasKeyboard: e.props.isFocused }, actionsOn($, shown, opened))
}
