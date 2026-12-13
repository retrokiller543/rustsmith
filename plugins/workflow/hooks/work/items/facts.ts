import { isReviewingIn } from '../findings/report'
import { writtenGate } from '../gate/digest'
import { isSettled } from '../gate/model'
import type { GateState } from '../records'
import { runningIn } from '../runs'
import type { BoardItem, Checkout, PlanTask } from '../state'
import { board, checkoutAt } from '../state'
import { overlaps, waitsFor } from '../tasks/waves'
import { branchesOf } from './checks'
import type { PlanItem, WorkBranch } from './model'
import type { TaskFacts } from './status'
import { taskStatus } from './status'

/** The branch of a plan that holds a task or the task a step belongs to; null for a task under **No branch** and for lines such as Review. */
export function branchOwning(plan: PlanItem, unit: Pick<PlanTask, 'id' | 'parent'>): WorkBranch | null {
  const id = unit.parent ?? unit.id

  return branchesOf(plan.stacks).find(branch => branch.tasks.includes(id)) ?? null
}

/** The steps of a task, or none for a step or a task without steps. */
export function stepsOf(unit: PlanTask, tasks: readonly PlanTask[]): PlanTask[] {
  return tasks.filter(task => task.parent === unit.id)
}

/** The checkout of a registered branch: the one at exactly its registered worktree, and only while it has exactly that branch checked out. Anything else is no checkout of it, so no gate, no pull request and no reviewers are known of it. */
export function checkoutOfBranch(branch: WorkBranch | null): Checkout | null {
  const checkout = branch?.worktree == null ? null : checkoutAt(branch.worktree)

  return checkout !== null && checkout.path === branch?.worktree && checkout.branch === branch.name ? checkout : null
}

/** The state of a checkout's gate as the status counts it. The gate counts only when the gate tool wrote it. A pass counts only for a code gate that still covers the tree; a stale pass or a pass of a plan gate is none. */
function gateStateOf(checkout: Checkout | null): GateState | null {
  const gate = checkout === null ? null : writtenGate(checkout)

  if (gate === null) return null

  return gate.state !== 'pass' || (gate.kind === 'code' && gate.freshness === 'current') ? gate.state : null
}

/** Whether the pull request of a checkout's branch was merged and holds what is checked out: its head commit is the checkout's and nothing is changed since. An old merged pull request of the same branch name counts for no new work. */
function isPullMerged(checkout: Checkout | null): boolean {
  const pull = checkout === null ? undefined : board.pullRequests.get(checkout.path)

  return checkout !== null && pull?.state === 'merged' && checkout.head !== null && pull.commit === checkout.head && checkout.changed === 0
}

/** Whether the review of a checkout's branch passed: its gate passed as `gateStateOf` counts it. */
export function hasPassed(checkout: Checkout | null): boolean {
  return gateStateOf(checkout) === 'pass'
}

/** Whether a branch of a registered plan is through its review: its gate passed, its pull request was merged, or every task of it is merged. */
export function isBranchPassed({ progress }: BoardItem, branch: WorkBranch): boolean {
  const checkout = checkoutOfBranch(branch)
  const isMerged = branch.tasks.length > 0 && branch.tasks.every(id => progress?.merged.has(id) === true)

  return hasPassed(checkout) || isPullMerged(checkout) || isMerged
}

/** What a worktree and its checkout know of a unit: the unit's tick, whether the agents named `ids` run in the worktree, and the review gate, reviewers and pull request of the checkout. `files` are the files of the unit and its steps; a null checkout has no gate and no pull request. */
export function factsIn(worktree: string | null, checkout: Checkout | null, unit: { isTicked: boolean; ids: readonly string[]; files: readonly string[]; isMerged?: boolean }): TaskFacts {
  const running = worktree === null ? new Set<string>() : runningIn(worktree)
  const rows = (checkout === null ? null : writtenGate(checkout))?.rows ?? []

  return {
    isTicked: unit.isTicked,
    isBuilding: unit.ids.some(id => running.has(id)),
    isReviewing: worktree !== null && checkout !== null && isReviewingIn(worktree),
    gate: gateStateOf(checkout),
    hasOpenRow: rows.some(row => !isSettled(row) && row.file !== null && unit.files.some(path => overlaps(path, row.file ?? ''))),
    isMerged: unit.isMerged === true || isPullMerged(checkout),
  }
}

/** What the board knows of one task or step of a plan an item registered: its tick, whether it is merged on the remote-tracking branch of its base, the agents running on it, and the review gate and pull request of the branch that holds it. A task of no branch has no gate. */
export function factsFor({ item, progress }: BoardItem, unit: PlanTask): TaskFacts {
  const branch = item.kind === 'plan' ? branchOwning(item, unit) : null
  const tasks = progress?.tasks ?? []
  const ids = [unit.id, ...stepsOf(unit, tasks).map(step => step.id)]

  return factsIn(branch?.worktree ?? null, checkoutOfBranch(branch), { isTicked: unit.done, ids, files: ids.flatMap(id => progress?.files.get(id) ?? []), isMerged: progress?.merged.has(unit.id) === true })
}

/** What a unit of a registered plan still waits on: each dependency not ticked, and each ticked one on another branch whose review has not passed yet. A dependency of no branch needs only its tick. This is what `run_tasks` answers with and the Tasks tab shows. */
export function unmetDependencies(entry: BoardItem, plan: PlanItem, unit: PlanTask): string[] {
  const tasks = entry.progress?.tasks ?? []
  const own = branchOwning(plan, unit)

  return waitsFor(unit, tasks).flatMap(id => {
    const dependency = tasks.find(task => task.id === id)
    const branch = dependency === undefined ? null : branchOwning(plan, dependency)

    if (dependency === undefined || !dependency.done) return [id]

    if (branch === null || branch.name === own?.name) return []

    return taskStatus(factsFor(entry, dependency)) === 'complete' ? [] : [`${id} until the review of ${branch.name} passed`]
  })
}
