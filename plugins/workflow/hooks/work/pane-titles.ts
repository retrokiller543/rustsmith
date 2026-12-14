import type { EngineInterface } from 'claude-code'

import { readQuestions } from './inbox/questions'
import type { Tab } from './panes'
import { countOf } from './records'
import { scopedInbox } from './scope/inbox'
import { scopedCheckouts } from './scope/model'
import { lastScope } from './scope/state'
import { repaint } from './state'

/** The name of each tab. */
export const TAB_NAMES: Readonly<Record<Tab, string>> = { work: 'Work', inbox: 'Needs you', tasks: 'Tasks', review: 'Review' }

/** How many findings failed in the last review of the worktrees of the shown work; the manual ones are counted in Needs you. */
function failedFindings(): number {
  return countOf(scopedCheckouts(lastScope()).flatMap(({ records }) => records.review?.results ?? []), 'fail')
}

/** How many items Needs you holds as last counted: null before any count, and `unreadable` when the last one failed. The band draws on every prompt and reads this instead of the questions. */
export type WaitingCount = number | 'unreadable' | null

let waiting: WaitingCount = null

/** The last count of what waits in Needs you, the one its tab shows. */
export function waitingCount(): WaitingCount {
  return waiting
}

/** How many things wait in each tab, as its name in the tab bar says. */
export function tabCounts(): Readonly<Record<Tab, WaitingCount>> {
  return { work: 0, inbox: waiting, tasks: 0, review: failedFindings() }
}

function remember($: EngineInterface, count: WaitingCount) {
  if (count === waiting) return

  waiting = count
  repaint($)
}

/** Counts what waits in Needs you again, and has the pane and the band drawn when it changed. A count that cannot be read is remembered as such, so neither keeps an old one, and fails nothing. */
export async function syncCounts($: EngineInterface) {
  remember($, await readQuestions($).then(book => scopedInbox($, book)).then(items => items.length, () => 'unreadable' as const))
}
