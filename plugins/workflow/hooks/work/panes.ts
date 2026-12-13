import type { DockedPane, Seat } from '../../types'

export type { DockedPane }

export const INBOX_PANE = 'workflow-inbox' satisfies DockedPane
export const WORK_PANE = 'workflow-work' satisfies DockedPane
export const REVIEW_PANE = 'workflow-review' satisfies DockedPane
export const TASKS_PANE = 'workflow-tasks' satisfies DockedPane
export const READER_PANE = 'workflow-reader'
export const WORKBENCH_PANE = 'workflow-workbench'

/** A seat that is a pane of its own, taking the whole window. */
export type FullSeat = Exclude<Seat, 'dock'>

/** The pane of each full seat. */
export const FULL_PANES: Readonly<Record<FullSeat, typeof READER_PANE | typeof WORKBENCH_PANE>> = { reader: READER_PANE, workbench: WORKBENCH_PANE }

/** A pane that draws Needs you: its docked tab, the Reader, or the Workbench, which has it as a column. */
export type NeedsYouPane = typeof INBOX_PANE | typeof READER_PANE | typeof WORKBENCH_PANE

/** The pane a hook for the panes of Needs you was raised for, whose event names it as any text. */
export function needsYouPane(requestId: string): NeedsYouPane {
  return requestId === READER_PANE || requestId === WORKBENCH_PANE ? requestId : INBOX_PANE
}
