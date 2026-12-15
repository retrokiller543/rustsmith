import type { RenderElement } from 'claude-code'

import type { Draft } from '../../../types'
import type { InboxItem } from '../inbox/collect'
import type { Unfolded } from '../inbox/expanded'
import { sectionOf, sectioned } from '../inbox/sections'
import { isYoloable } from '../inbox/yolo'
import { progressBar, sectionRule } from './card'
import { type CardActions, type Shown, foldedCard, innerColumns, isAnswerable, openCard } from './inbox-card'
import { type Elements, uniqueKeys } from './shared'
import { drawTab, hintRow, type ViewKeys, viewHints } from './tab-bar'

/** What the tab's controls do: those of its cards, going to the next or previous item or to the answer field of the open one, sending every draft as one message, leaving the rest to the agent or dropping the drafts. */
export type InboxActions = CardActions & {
  move: (step: 1 | -1) => void
  write: () => void
  send: () => void
  yolo: () => void
  discard: () => void
}

/** What the tab is drawn from: its items in order, the drafts, the key of the card that is open, what is unfolded, what is typed in the answer field of the open item, its texts as they are drawn, the columns it has and the rows the pane may show at once, whether it is the Reader, whether an approval is for the stored text of the open plan, and whether the open item is cut here. */
export type InboxView = {
  items: readonly InboxItem[]
  drafts: readonly Draft[]
  focus: string | null
  unfolded: Unfolded
  typed: string
  texts: ReadonlyMap<string, RenderElement>
  columns: number
  bodyRows: number
  isReading: boolean
  isExact: boolean
  isCut: boolean
}

/** A short FNV-1a hash, so keys that read the same once cut still differ. */
function hash(text: string): string {
  let value = 0x811c9dc5

  for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193)

  return (value >>> 0).toString(36)
}

export function slug(key: string): string {
  return `${key.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 72)}-${hash(key)}`
}

/**
 * One element id per item. The engine refuses a whole tree that repeats a key, and two items can
 * share theirs (two findings of one rule in one file), so a repeat gets a number.
 */
export function elementIds(items: readonly InboxItem[]): string[] {
  return uniqueKeys(items.map(item => slug(item.key)))
}

/** The key of each item's card: the item's own, with a number for a repeat, so each card opens, unfolds and turns on its own. */
export function cardKeys(items: readonly InboxItem[]): string[] {
  return uniqueKeys(items.map(item => item.key))
}

/** Each item with its element id, the key of its card and its draft, in the order given. Items that share a key share their draft. */
export function shownItems(items: readonly InboxItem[], drafts: readonly Draft[]): Shown[] {
  const ids = elementIds(items)
  const cards = cardKeys(items)

  return items.map((item, index) => ({ item, id: ids[index] ?? slug(item.key), card: cards[index] ?? item.key, draft: item.held !== undefined ? undefined : drafts.find(draft => draft.key === item.key) }))
}

/** The item whose card is open. */
export function openedItem(shown: readonly Shown[], focus: string | null): Shown | undefined {
  return shown.find(one => one.card === focus)
}

/** How many answers are drafted of those asked for, and the buttons that send them, drop them or leave the rest to the agent. */
export function sendBar(elements: Elements, shown: readonly Shown[], actions: InboxActions) {
  const { Box, Button } = elements
  const asked = shown.filter(({ item }) => sectionOf(item.kind) !== 'notifications')
  const ready = shown.filter(({ draft }) => draft !== undefined).length
  const left = shown.filter(({ item, draft }) => isYoloable(item) && draft === undefined).length

  if (!shown.some(({ item }) => isAnswerable(item))) return null

  return (
    <Box key="send-bar" flexDirection="column">
      {asked.length > 0 && progressBar(elements, 'Answered', asked.filter(({ draft }) => draft !== undefined).length, asked.length)}
      <Box flexWrap="wrap" columnGap={1}>
        <Button key="send" label={ready === 0 ? 'Send' : `Send ${ready}`} hotkey="0" variant={ready > 0 ? 'primary' : undefined} onPress={actions.send} />
        {ready > 0 && <Button key="discard" label="Discard" onPress={actions.discard} />}
        {left > 0 && <Button key="yolo" label={`Let the agent decide ${left}`} onPress={actions.yolo} />}
      </Box>
    </Box>
  )
}

/** The keys that work while the pane has the keyboard, and after them the `more` of the pane. The letters that have no button of their own are buttons here, since a key only presses a button. */
export function hintLine(elements: Elements, open: InboxItem, actions: InboxActions, more: readonly RenderElement[]) {
  const { Text, Button } = elements
  const hasDigits = open.options.length > 0 && open.approves === undefined && open.held === undefined

  return hintRow(elements, [
    <Button key="hint-next" plain dimColor hotkey="j" label="next" onPress={() => actions.move(1)} />,
    <Button key="hint-previous" plain dimColor hotkey="k" label="previous" onPress={() => actions.move(-1)} />,
    hasDigits && <Text dimColor>{open.options.length === 1 ? '1: choose' : `1-${Math.min(9, open.options.length)}: choose`}</Text>,
    isAnswerable(open) && <Button key="hint-note" plain dimColor hotkey="n" label="note" onPress={actions.write} />,
    isAnswerable(open) && <Text dimColor>0: send</Text>,
    ...more,
  ])
}

/** The line a tab with nothing waiting draws. */
export function emptyLine({ Text }: Elements) {
  return <Text dimColor>Nothing needs you right now.</Text>
}

/** The sections of the tab, each its items as cards, the open one whole, with `switcher` under its head when the pane has one. */
export function inboxCards(elements: Elements, { items, drafts, focus, unfolded, typed, texts, columns, bodyRows, isReading, isExact, isCut }: InboxView, actions: InboxActions, switcher?: RenderElement) {
  const { Box } = elements
  const shown = shownItems(items, drafts)
  const opened = openedItem(shown, focus)
  const look = { unfolded, typed, texts, columns: innerColumns(columns), bodyRows, isReading, isExact, isCut }

  return sectioned(shown, one => one.item.kind).map(({ section, heading, entries }) => (
    <Box key={`section-${section}`} flexDirection="column" marginBottom={1}>
      {sectionRule(elements, `${heading.toUpperCase()} · ${entries.length}`, columns)}
      {entries.map(one => (one === opened ? openCard(elements, one, look, actions, switcher) : foldedCard(elements, one, actions)))}
    </Box>
  ))
}

/**
 * The Needs you tab: everything waiting on the person, one card per item, the one in focus open,
 * answered one by one and sent as one message. The cards scroll; the tab bar above them, and the
 * bar that sends the answers and the hint line below, stay. The keys of the full views work with no
 * item too. A Reader that did not get the whole window is drawn so as well, without a tab bar.
 */
export function drawInbox(elements: Elements, view: InboxView, actions: InboxActions, keys: ViewKeys, bar: RenderElement | null) {
  const { Box } = elements
  const { items, drafts, focus } = view
  const shown = shownItems(items, drafts)
  const opened = openedItem(shown, focus)

  if (opened === undefined) return drawTab(elements, bar, emptyLine(elements), keys)

  return (
    <Box flexDirection="column">
      {bar}
      <Box key="items" flexDirection="column" overflowY="scroll">
        {inboxCards(elements, view, actions)}
      </Box>
      {sendBar(elements, shown, actions)}
      {keys.hasKeyboard && hintLine(elements, opened.item, actions, viewHints(elements, keys))}
    </Box>
  )
}
