import type { RenderChildren, RenderElement } from 'claude-code'

import { sectionRule } from './card'
import { type InboxActions, type InboxView, emptyLine, hintLine, inboxCards, openedItem, sendBar, shownItems } from './inbox'
import type { Shown } from './inbox-card'
import { type ReviewActions, type ReviewView, drawReview } from './review'
import type { Elements } from './shared'
import { type SourceActions, type ViewLook, viewHint, viewRow } from './source'
import { hintRow, type ViewKeys, viewHints } from './tab-bar'
import { type TasksActions, type TasksView, drawTasks } from './tasks'
import { type WorkActions, type WorkView, drawWork } from './work'

/** How the Workbench is laid out in a pane: three columns, two, or neither, when the pane is too narrow for either. */
export type Layout = { kind: 'three'; widths: readonly [number, number, number] } | { kind: 'two'; widths: readonly [number, number] } | { kind: 'narrow' }

/** The layout with columns side by side. */
export type Wide = Exclude<Layout, { kind: 'narrow' }>

/** What the Needs you column is drawn from, and what its controls do: the cards of the tab, with the look of the open one's two views, or why they could not be read. */
export type Needs = { kind: 'read'; view: InboxView; look: ViewLook | null; actions: InboxActions & SourceActions } | { kind: 'unread'; reason: string }

/** What the Workbench is drawn from: the columns of the pane, and what each tab is drawn from at the width its column gets. */
export type WorkbenchView = {
  columns: number
  work: Omit<WorkView, 'columns'>
  tasks: Omit<TasksView, 'columns'>
  review: Omit<ReviewView, 'columns'>
  needs: Needs
}

/** What the Workbench's controls do: those of Work, Tasks and Review; those of Needs you are drawn with it. */
export type WorkbenchActions = { work: WorkActions; tasks: TasksActions; review: ReviewActions }

/** The columns from which two columns stand side by side, and from which there are three. */
export const TWO_FROM = 100
const THREE_FROM = 130
const GAP = 2
const NO_TEXT = 'Needs you could not be read'
const NEEDS_YOU = 'NEEDS YOU'

/** The layout of a pane `columns` wide, with the width each column gets: the columns share what the gaps leave, and the last, which holds the cards, takes the remainder. */
export function layoutOf(columns: number): Layout {
  const width = (count: number) => Math.floor((columns - GAP * (count - 1)) / count)

  if (columns >= THREE_FROM) return { kind: 'three', widths: [width(3), width(3), columns - 2 * GAP - 2 * width(3)] }

  if (columns >= TWO_FROM) return { kind: 'two', widths: [width(2), columns - GAP - width(2)] }

  return { kind: 'narrow' }
}

/** A column `width` cells wide, headed by a rule with the name of what it holds. */
function column({ Box }: Elements, key: string, width: number, children: RenderChildren) {
  return (
    <Box key={`column-${key}`} flexDirection="column" width={width} flexShrink={0}>
      {children}
    </Box>
  )
}

/** The Work tab's items under a heading. */
function workPart(elements: Elements, view: WorkbenchView, width: number, actions: WorkbenchActions) {
  const { Box, Text } = elements
  const { attached, other } = view.work.plan

  return (
    <Box key="part-work" flexDirection="column">
      {sectionRule(elements, 'WORK ITEMS', width)}
      {attached === null && other.total === 0 && <Text dimColor>No work item yet.</Text>}
      {drawWork(elements, { ...view.work, columns: width }, actions.work)}
    </Box>
  )
}

/** The Tasks tab's plans, and under them the Review tab's findings, each under a heading. */
function reviewParts(elements: Elements, view: WorkbenchView, width: number, actions: WorkbenchActions) {
  const { Box } = elements

  return [
    <Box key="part-tasks" flexDirection="column" marginTop={1}>
      {sectionRule(elements, 'TASKS', width)}
      {drawTasks(elements, { ...view.tasks, columns: width }, actions.tasks)}
    </Box>,
    <Box key="part-review" flexDirection="column" marginTop={1}>
      {sectionRule(elements, 'REVIEW', width)}
      {drawReview(elements, { ...view.review, columns: width }, actions.review)}
    </Box>,
  ]
}

/** The cards of Needs you, `opened` the open one with the switch between its two views; or, under the same heading with a ? for the count, why they could not be read. */
function needsPart(elements: Elements, { needs }: WorkbenchView, opened: Shown | undefined, width: number) {
  const { Box, Text } = elements

  if (needs.kind === 'unread') {
    return (
      <Box key="part-needs" flexDirection="column">
        {sectionRule(elements, `${NEEDS_YOU} · ?`, width)}
        <Text color="error">{`${NO_TEXT}: ${needs.reason}`}</Text>
      </Box>
    )
  }

  const { view, look } = needs
  const switcher = opened === undefined || look === null ? undefined : viewRow(elements, opened, look, needs.actions)

  return (
    <Box key="part-needs" flexDirection="column">
      {sectionRule(elements, `${NEEDS_YOU} · ${view.items.length}`, view.columns)}
      {view.items.length === 0 ? emptyLine(elements) : inboxCards(elements, view, needs.actions, switcher)}
    </Box>
  )
}

/** The columns of a layout, with `opened` the item whose card is open, each drawn from the tabs' own functions at its width: the items of Work, the plans of Tasks with the findings of Review, and the cards of Needs you. In two columns Work, Tasks and Review stand in the first. */
function columnsOf(elements: Elements, view: WorkbenchView, opened: Shown | undefined, layout: Wide, actions: WorkbenchActions) {
  const [first = 1, second = 1] = layout.widths

  if (layout.kind === 'two') {
    return [column(elements, 'work', first, [workPart(elements, view, first, actions), ...reviewParts(elements, view, first, actions)]), column(elements, 'needs', second, needsPart(elements, view, opened, second))]
  }

  const [, , third = 1] = layout.widths

  return [column(elements, 'work', first, workPart(elements, view, first, actions)), column(elements, 'review', second, reviewParts(elements, view, second, actions)), column(elements, 'needs', third, needsPart(elements, view, opened, third))]
}

/** The keys that work while the pane has the keyboard: those of the open item and its two views, and those of the full views; with no item open, only the latter. */
function hints(elements: Elements, needs: Needs, opened: Shown | undefined, keys: ViewKeys) {
  if (needs.kind === 'unread' || opened === undefined) return hintRow(elements, viewHints(elements, keys))

  return hintLine(elements, opened.item, needs.actions, [viewHint(elements, opened, needs.look?.isSource ?? false, needs.actions), ...viewHints(elements, keys)])
}

/** What is drawn of a long text there was no room for, with the line that says where it is whole, `home` the view that shows it; with nothing drawn of it the line says that it is left out. */
export function cutText({ Box, Text }: Elements, drawn: RenderElement | undefined, home: string): RenderElement {
  return (
    <Box flexDirection="column">
      {drawn}
      <Text color="warning">{`${drawn === undefined ? 'Left out' : 'Cut'} here. ${home} shows it whole.`}</Text>
    </Box>
  )
}

/** The pane when it is too narrow for the columns: what it needs, and the way back to the docked tab. */
export function drawTooNarrow(elements: Elements, columns: number, keys: ViewKeys) {
  const { Box, Text, Button } = elements

  return (
    <Box flexDirection="column">
      <Text bold>Workbench</Text>
      <Text>{`needs ${TWO_FROM} columns,`}</Text>
      <Text>{`this pane has ${columns}.`}</Text>
      <Button key="narrow-dock" label="Dock" variant="primary" onPress={() => keys.go('w')} />
      {keys.hasKeyboard && hintRow(elements, viewHints(elements, keys))}
    </Box>
  )
}

/**
 * The Workbench at the full seat: work items, tasks with their review, and Needs you side by side, scrolling as one, with what sends the answers and the hints below. The layout is that of the pane, which is wide enough for columns; a narrower one is `drawTooNarrow`.
 */
export function drawWorkbench(elements: Elements, view: WorkbenchView, layout: Wide, actions: WorkbenchActions, keys: ViewKeys) {
  const { Box } = elements
  const { needs } = view
  const shown = needs.kind === 'read' ? shownItems(needs.view.items, needs.view.drafts) : []
  const opened = needs.kind === 'read' ? openedItem(shown, needs.view.focus) : undefined

  return (
    <Box flexDirection="column">
      <Box key="columns" flexDirection="column" overflowY="scroll">
        <Box columnGap={GAP}>{columnsOf(elements, view, opened, layout, actions)}</Box>
      </Box>
      {needs.kind === 'read' && sendBar(elements, shown, needs.actions)}
      {keys.hasKeyboard && hints(elements, needs, opened, keys)}
    </Box>
  )
}
