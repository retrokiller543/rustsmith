import { UNIT_ID } from '../plan'
import { branchOf } from './brief'
import { taskBlocks } from './files'

export const MISSING_BRANCH = "a **Branch:** line naming the plan's branch"
export const MISSING_TASKS = 'task lines such as - [ ] **T1 — <title>** — done when: <check>'

const DONE_WHEN = /\bdone[ -]when\b/i

/** What a plan lacks that the sidebar and `run_tasks` read: a Branch line, task lines, and a done-when on each task and step; empty when it lacks none. */
export function checkPlan(text: string): string[] {
  const units = [...taskBlocks(text)].filter(([key]) => UNIT_ID.test(key))
  const bare = units.filter(([, block]) => !DONE_WHEN.test(block)).map(([key]) => key)
  const missing: string[] = []

  if (branchOf(text) === null) missing.push(MISSING_BRANCH)

  if (units.length === 0) missing.push(MISSING_TASKS)
  else if (bare.length > 0) missing.push(`a done when on ${bare.join(', ')}`)

  return missing
}
