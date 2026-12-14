import type { DockedPane } from '../../types'

export type { DockedPane }

export const INBOX_PANE = 'workflow-inbox' satisfies DockedPane
export const WORK_PANE = 'workflow-work' satisfies DockedPane
export const REVIEW_PANE = 'workflow-review' satisfies DockedPane
export const TASKS_PANE = 'workflow-tasks' satisfies DockedPane
export const READER_PANE = 'workflow-reader'

/** A pane that draws Needs you: its docked tab, or the Reader. */
export type NeedsYouPane = typeof INBOX_PANE | typeof READER_PANE

/** The pane a hook for both panes of Needs you was raised for, whose event names it as any text. */
export function needsYouPane(requestId: string): NeedsYouPane {
  return requestId === READER_PANE ? READER_PANE : INBOX_PANE
}
