import type { InboxKind } from '../inbox/collect'
import { sectioned } from '../inbox/sections'
import { fitted } from './cells'
import { type InboxActions, type InboxView, hintLine, sendBar } from './inbox'
import { TONE, type HeadLook, type Opened, type Shown, bodyBlock, itemAnswer, itemHead, partOf, titleOf } from './inbox-card'
import { codeId } from './finding-code'
import type { Goal, Reading } from './reading'
import type { Elements } from './shared'
import { type SourceActions, viewHint, viewSwitch } from './source'

/** The columns from which the list stands beside the open item; under them a line says which item it is. */
const LIST_FROM = 100
const LIST_COLUMNS = 30
/** The rule between the list and the item, with a space on both sides. */
const RULE = ' │ '
/** The most rows that stay under what scrolls when the list is shown: the progress, the buttons, the hints and the engine's count of the rest, and two to spare. */
const PINNED_ROWS = 6
const MARKER = '▸ '
const HEADING_COLUMNS = 24

/** What the controls of the Reader do: those of the tab, showing an item as it is stored, and going to a heading of its text. */
export type ReaderActions = InboxActions & SourceActions & { jump: (shown: Shown, goal: Goal) => void }

/** What the Reader is drawn from: what is unfolded, the open item's texts as they are drawn, the pane's columns, whether it has the keyboard, its items, the open one and that one as it is read, and where its window stands, as the first row it shows and the rows the pane has. */
export type ReaderView = Pick<InboxView, 'unfolded' | 'texts' | 'columns' | 'hasKeyboard'> & { shown: readonly Shown[]; opened: Shown; reading: Reading; scroll: { offset: number; bodyRows: number } }

/** A row of the list: the heading of a section, the blank one before the next, or an item. */
type Row = { kind: 'heading'; text: string } | { kind: 'blank' } | { kind: 'item'; shown: Shown }

/** What tells the kind of an item in the list. */
const MARK: Record<InboxKind, string> = {
  question: '?',
  plan: '?',
  approval: '▣',
  decision: '◆',
  manual: '◆',
  ready: '▣',
  consent: '▣',
  blocked: '!',
  handoff: '●',
  done: '●',
}

/** The columns the open item has in a Reader `columns` wide. */
export function itemColumns(columns: number): number {
  return columns < LIST_FROM ? columns : columns - LIST_COLUMNS - RULE.length
}

/** The rows of the list, section by section as the tab has them. */
function rowsOf(shown: readonly Shown[]): Row[] {
  return sectioned(shown, one => one.item.kind).flatMap(({ heading, entries }, index) => [
    ...(index === 0 ? [] : [{ kind: 'blank' as const }]),
    { kind: 'heading' as const, text: `${heading.toUpperCase()} · ${entries.length}` },
    ...entries.map(one => ({ kind: 'item' as const, shown: one })),
  ])
}

/** At most `height` of the rows, with the one of the open item among them. */
function windowOf(rows: readonly Row[], opened: Shown, height: number): readonly Row[] {
  const at = rows.findIndex(row => row.kind === 'item' && row.shown === opened)
  const start = Math.max(0, Math.min(at - Math.floor(height / 2), rows.length - height))

  return rows.slice(start, start + height)
}

/** One row of the list. An item is a button that opens it: a marker on the open one, a tick or the mark of its kind, and its title as far as it fits. */
function listRow({ Text, Button }: Elements, row: Row, index: number, opened: Shown, actions: ReaderActions) {
  if (row.kind === 'blank') return <Text key={`row-${index}`}> </Text>

  if (row.kind === 'heading') return <Text key={`row-${index}`} bold dimColor>{row.text}</Text>

  const { shown } = row
  const { item, id, draft } = shown
  const isAnswered = draft !== undefined
  const isOpen = shown === opened
  const title = fitted(titleOf(item), LIST_COLUMNS - MARKER.length - '? '.length)

  return (
    <Button key={`open-${id}`} plain autoFocus={isOpen ? true : undefined} label={title} onPress={() => actions.open(shown)}>
      <Text>{isOpen ? MARKER : ' '.repeat(MARKER.length)}</Text>
      <Text color={isAnswered ? 'success' : TONE[item.kind]}>{isAnswered ? '✓ ' : `${MARK[item.kind]} `}</Text>
      <Text bold={isOpen} dimColor={isAnswered && !isOpen}>{title}</Text>
    </Button>
  )
}

/** The list of items with a rule at its right. It scrolls with the item, so it is moved down by as many rows as the window was, and is never higher than the window, or it would make what scrolls longer each time. */
function itemList(elements: Elements, shown: readonly Shown[], opened: Shown, { offset, bodyRows }: ReaderView['scroll'], actions: ReaderActions) {
  const { Box, Text } = elements
  const height = Math.max(1, bodyRows - PINNED_ROWS)

  return (
    <Box key="list" flexShrink={0} marginTop={offset}>
      <Box flexDirection="column" width={LIST_COLUMNS} flexShrink={0}>
        {windowOf(rowsOf(shown), opened, height).map((row, index) => listRow(elements, row, index, opened, actions))}
      </Box>
      <Box width={RULE.length} flexShrink={0}>
        <Text dimColor>{Array<string>(height).fill(RULE).join('\n')}</Text>
      </Box>
    </Box>
  )
}

/** Which item is open, in place of the list, between the buttons that go to the one before and the one after it; an end has no button. */
function pager({ Box, Text, Button }: Elements, at: number, count: number, actions: ReaderActions) {
  return (
    <Box key="pager" columnGap={1}>
      {at > 0 ? <Button key="pager-previous" plain label="◂" onPress={() => actions.move(-1)} /> : <Text dimColor>◂</Text>}
      <Text>{`${at + 1} of ${count}`}</Text>
      {at < count - 1 ? <Button key="pager-next" plain label="▸" onPress={() => actions.move(1)} /> : <Text dimColor>▸</Text>}
    </Box>
  )
}

/** The headings of a plan, each a button that goes there, and how many more there are than it lists. */
function outlineOf({ Box, Text, Button }: Elements, opened: Shown, { outline, left }: Reading, actions: ReaderActions) {
  if (outline.length === 0) return null

  return (
    <Box key={`outline-${opened.id}`} flexWrap="wrap" columnGap={2} marginTop={1}>
      <Text dimColor>Go to:</Text>
      {outline.map((goal, index) => (
        <Button key={`jump-${opened.id}-${index}`} plain label={fitted(goal.title, HEADING_COLUMNS) || '–'} onPress={() => actions.jump(opened, goal)} />
      ))}
      {left > 0 && <Text dimColor>{`and ${left} more`}</Text>}
    </Box>
  )
}

/** The open item, whole: what it is, the switch between its two views with what is known of a plan's stored text, its outline, the text and the answer. */
function openItem(elements: Elements, opened: Shown, look: Opened, reading: Reading, head: HeadLook, actions: ReaderActions) {
  const { Box, Text } = elements
  const { boxes, isSource, stored } = reading
  const part = partOf(opened, look)
  const hasNoText = part === null && [...look.texts.keys()].every(key => key === codeId(opened.id))
  const text = (
    <Box flexDirection="column">
      {boxes.map(({ key, text: id }, index) => <Box key={key} flexDirection="column" marginTop={index > 0 && !isSource ? 1 : undefined}>{look.texts.get(id)}</Box>)}
    </Box>
  )

  return (
    <Box key="item" flexDirection="column" width={look.columns} flexShrink={0}>
      {itemHead(elements, opened, head, actions)}
      <Box flexWrap="wrap" columnGap={2} marginTop={1}>
        {viewSwitch(elements, opened, isSource, actions)}
        {stored !== null && <Text dimColor={stored.isApproved} color={stored.isApproved ? undefined : 'error'}>{stored.line}</Text>}
      </Box>
      {outlineOf(elements, opened, reading, actions)}
      {part !== null && bodyBlock(elements, opened, part, text, look.isExact)}
      {isSource && hasNoText && <Text dimColor>There is no text besides the title.</Text>}
      {itemAnswer(elements, opened, look, actions)}
    </Box>
  )
}

/**
 * The Reader in a full seat: the open item with the list of all beside it, or under 100 columns a
 * line that says which one it is. Both scroll in one box, since the engine allows no more, and the
 * list keeps its place. What sends the answers and the hints stay below, as on the tab.
 */
export function drawReader(elements: Elements, { shown, opened, unfolded, texts, columns, hasKeyboard, reading, scroll }: ReaderView, actions: ReaderActions) {
  const { Box, Text } = elements
  const hasList = columns >= LIST_FROM
  const at = shown.indexOf(opened)
  const look = { unfolded, texts, columns: itemColumns(columns), isReading: true, isExact: reading.stored?.isApproved ?? true }

  return (
    <Box flexDirection="column">
      {!hasList && pager(elements, at, shown.length, actions)}
      <Box key="items" flexDirection="column" overflowY="scroll">
        <Box>
          {hasList && itemList(elements, shown, opened, scroll, actions)}
          {openItem(elements, opened, look, reading, { position: hasList ? `${at + 1} of ${shown.length}` : '', isListed: hasList, isExact: look.isExact }, actions)}
        </Box>
      </Box>
      {sendBar(elements, shown, actions)}
      {hasKeyboard &&
        hintLine(
          elements,
          opened.item,
          actions,
          <>
            {viewHint(elements, opened, reading.isSource, actions)}
            <Text dimColor>esc: leave</Text>
          </>,
        )}
    </Box>
  )
}
