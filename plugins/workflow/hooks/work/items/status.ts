import { isOpenGate } from '../gate/model'
import type { GateState } from '../records'

/** Where a task or step stands, read from evidence and never stored: the tick, the agents that run and the review gate of its branch. */
export type TaskStatus = 'not-started' | 'working' | 'work-complete' | 'reviewing' | 'fixing' | 'complete'

/**
 * What decides a status. `isTicked` is the tick in `plan.md`, which means the lead verified the done-when.
 * `isBuilding` says the unit's agent, or one of its steps' agents, runs. `isReviewing` says a reviewer runs
 * on the unit's branch. `gate` is the state of that branch's last gate, null when it has none, and
 * `hasOpenRow` says one of its rows not yet settled lies in the unit's files. `isMerged` says the pull request
 * of the branch was merged.
 */
export type TaskFacts = {
  isTicked: boolean
  isBuilding: boolean
  isReviewing: boolean
  gate: GateState | null
  hasOpenRow: boolean
  isMerged: boolean
}

/** Whether a gate has findings to fix: it is fixing, or closed blocked. */
function isFixing(gate: GateState | null): boolean {
  return gate === 'fixing' || gate === 'blocked'
}

/** The status of a task or step; the first line that holds wins. The first two lines need a ticked unit, since ticking on a pass would change `plan.md` after the gate reviewed it. */
export function taskStatus(facts: TaskFacts): TaskStatus {
  const { isTicked, isBuilding, isReviewing, gate, hasOpenRow, isMerged } = facts
  const isOpen = gate !== null && isOpenGate(gate)

  if (isTicked && ((isFixing(gate) && hasOpenRow) || (isBuilding && isOpen))) return 'fixing'

  if (isTicked && (isReviewing || isOpen)) return 'reviewing'

  if (!isTicked && isBuilding) return 'working'

  if (isTicked && (gate === 'pass' || isMerged)) return 'complete'

  return isTicked ? 'work-complete' : 'not-started'
}
