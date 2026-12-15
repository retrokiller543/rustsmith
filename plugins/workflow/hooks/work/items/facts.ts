import { isReviewingIn } from '../findings/report'
import { writtenGate } from '../gate/digest'
import { isSettled } from '../gate/model'
import type { GateRow, GateState } from '../records'
import { runningIn } from '../runs'
import type { BoardItem, Checkout, ForgeStatus, PlanTask } from '../state'
import { board, checkoutAt } from '../state'
import { overlaps, waitsFor } from '../tasks/waves'
import { branchesOf } from './checks'
import type { PlanItem, WorkBranch, WorkItem } from './model'
import { branchesIn } from './model'
import type { BranchFacts, PullFacts, Stage } from './stages'
import { branchStage, isOpen, isPullRead, planStage } from './stages'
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

/** This session's work in the order the tabs draw it: the newest that is not merged first, then the rest newest first. `newestLast` is in the order the board holds it, the newest last. */
export function openFirst<T>(newestLast: readonly T[], isOpen: (one: T) => boolean): T[] {
  const newest = [...newestLast].reverse()
  const open = newest.find(isOpen)

  return open === undefined ? newest : [open, ...newest.filter(one => one !== open)]
}

/** Whether a read of the forge says what its pull requests are: it was read, or the repository has no origin and so no pull requests. Anything else, a missing read included, leaves them unknown. */
export function isForgeStatusRead(status: ForgeStatus | undefined): boolean {
  return status?.kind === 'ok' || status?.kind === 'no-origin'
}

/** Whether the forge of every repository of an item was read, which the band and the Work tab both ask before they call a red fact current. */
export function isItemForgeRead(entry: BoardItem): boolean {
  return forgeOf(entry).every(status => isForgeStatusRead(status))
}

/** The state of a checkout's gate as the status counts it. The gate counts only when the gate tool wrote it. A pass counts only for a code gate that still covers the tree; a stale pass or a pass of a plan gate is none. */
function gateStateOf(checkout: Checkout | null): GateState | null {
  const gate = checkout === null ? null : writtenGate(checkout)

  if (gate === null) return null

  return gate.state !== 'pass' || (gate.kind === 'code' && gate.freshness === 'current') ? gate.state : null
}

/** Whether the pull request of a checkout's branch was merged. The one whose number is kept for the branch, `kept`, counts whatever is checked out, since the forge may have rebased it. Any other may be an old one of the same branch name, so it counts only while it holds what is checked out: its head commit is the checkout's and nothing is changed since. */
function isPullMerged(checkout: Checkout | null, kept: number | null): boolean {
  const pull = checkout === null ? undefined : board.pullRequests.get(checkout.path)

  if (checkout === null || pull?.state !== 'merged') return false

  return pull.number === kept || (checkout.head !== null && pull.commit === checkout.head && checkout.changed === 0)
}

/** Whether cleanup recorded the merge of a branch, whose worktree may be gone by now. A branch checked out again at another commit, or changed since, holds new work, which that merge does not cover. */
function isMergeRecorded(branch: WorkBranch | null): boolean {
  const checkout = checkoutOfBranch(branch)

  return branch?.merged !== undefined && (checkout === null || (checkout.head === branch.merged && checkout.changed === 0))
}

/** Whether every task of a branch is merged, or the merge of the branch itself was recorded. */
function isBranchMerged({ progress }: BoardItem, branch: WorkBranch): boolean {
  return isMergeRecorded(branch) || (branch.tasks.length > 0 && branch.tasks.every(id => progress?.merged.has(id) === true))
}

/** Whether the review of a checkout's branch passed: its gate passed as `gateStateOf` counts it. */
export function hasPassed(checkout: Checkout | null): boolean {
  return gateStateOf(checkout) === 'pass'
}

/** Whether a branch of a registered plan is through its review: its gate passed, its pull request was merged, or every task of it is merged. */
export function isBranchPassed(entry: BoardItem, branch: WorkBranch): boolean {
  const checkout = checkoutOfBranch(branch)

  return hasPassed(checkout) || isPullMerged(checkout, branch.pull) || isBranchMerged(entry, branch)
}

/** The pull request of a checkout's branch as the board holds it, with what the watch knows of it; null for none, and for a merged one that does not count for the branch, whose kept number is `kept`. */
function pullOf(checkout: Checkout | null, kept: number | null): PullFacts | null {
  const pull = checkout === null ? undefined : board.pullRequests.get(checkout.path)
  const watched = board.watch?.pulls.find(one => one.number === pull?.number && one.branch === checkout?.branch)

  if (pull === undefined || (pull.state === 'merged' && !isPullMerged(checkout, kept))) return null

  return { number: pull.number, state: pull.state, ci: pull.ci, openBotThreads: watched?.openBotThreads ?? null, isConflicted: watched?.isConflicted ?? null }
}

/** What the board knows of one branch of an item, which its stage is read from. */
export function branchFacts(entry: BoardItem, branch: WorkBranch): BranchFacts {
  const { item, progress } = entry
  const checkout = checkoutOfBranch(branch)
  const done = (progress?.tasks ?? []).filter(task => task.done && branch.tasks.includes(task.id)).length

  return {
    isApproved: item.kind === 'act' || item.approved !== null,
    ticks: branch.tasks.length === 0 ? null : { done, total: branch.tasks.length },
    hasPassed: hasPassed(checkout),
    pull: pullOf(checkout, branch.pull),
    isMerged: isBranchMerged(entry, branch),
    isHandedOff: item.handedOffAt !== null,
  }
}

/** The stage of a whole item as the board knows it: the earliest of its branches. */
export function itemStage(entry: BoardItem): Stage {
  return planStage(branchesIn(entry.item).map(branch => branchStage(branchFacts(entry, branch))))
}

/** Whether an item is not merged yet. */
export function isUnmerged(entry: BoardItem): boolean {
  return itemStage(entry) !== 'merged'
}

/** The newest work this session registered that is not merged; null without any. */
export function newestUnmerged(): BoardItem | null {
  return board.items.filter(entry => entry.isMine && isUnmerged(entry)).at(-1) ?? null
}

/** The paths of the checkouts that hold a branch of an item. */
export function checkoutPathsOf(item: WorkItem): Set<string> {
  return new Set(branchesIn(item).flatMap(branch => checkoutOfBranch(branch)?.path ?? []))
}

/** The last read of the forge of each repository the item has a worktree in, or of every repository when it has none; a repository not read yet is waiting. */
export function forgeOf(entry: BoardItem): ForgeStatus[] {
  const repos = new Set(branchesIn(entry.item).flatMap(branch => checkoutOfBranch(branch)?.repo ?? []))

  if (repos.size === 0) return [...board.forge.values()]

  return [...repos].map((repo): ForgeStatus => board.forge.get(repo) ?? { kind: 'waiting' })
}

/** The open and draft pull requests of the branches of an item, as the board knows them. A merged or closed one is not among them. */
export function openPulls(entry: BoardItem): PullFacts[] {
  return branchesIn(entry.item).flatMap(branch => branchFacts(entry, branch).pull ?? []).filter(pull => isOpen(pull))
}

/** Whether the stage of a branch rests on what the forge says of its pull request: at ship, green and review always, and at build for work without tasks that has no pull request, since the pull request is what would make it built. */
function restsOnForge(stage: Stage, { ticks, pull }: BranchFacts): boolean {
  return stage === 'build' ? ticks === null && pull === null : stage === 'ship' || stage === 'green' || stage === 'review'
}

/** Whether every fact the stage of an item rests on was read, which the band and the Work tab both ask. For the branches at that stage that rest on the forge (see `restsOnForge`) the forge of the item's repositories must have been read, and there must be at least one such read, and each of the branches must have a checkout, since pull requests are kept by checkout path and a branch without one has none to look up. At green and review the threads of those pull requests must have been read too. Other stages rest on nothing the forge says. */
export function isStageRead(entry: BoardItem, stage: Stage): boolean {
  const here = branchesIn(entry.item).map(branch => ({ branch, facts: branchFacts(entry, branch) })).filter(({ facts }) => branchStage(facts) === stage)
  const asking = here.filter(({ facts }) => restsOnForge(stage, facts))
  const statuses = forgeOf(entry)

  if (asking.length === 0) return true

  if (statuses.length === 0 || !statuses.every(status => isForgeStatusRead(status)) || asking.some(({ branch }) => checkoutOfBranch(branch) === null)) return false

  return stage === 'ship' || stage === 'build' || asking.every(({ facts }) => isPullRead(facts.pull))
}

/** The rows of a checkout's gate that are not settled and name a file that one of `files` can be: the open rows in a unit's files. A checkout that is none, or has no gate the gate tool wrote, has none. */
export function openRowsIn(checkout: Checkout | null, files: readonly string[]): GateRow[] {
  const rows = (checkout === null ? null : writtenGate(checkout))?.rows ?? []

  return rows.filter(row => !isSettled(row) && row.file !== null && files.some(path => overlaps(path, row.file ?? '')))
}

/** What a worktree and its checkout know of a unit: the unit's tick, whether the agents named `ids` run in the worktree, and the review gate, reviewers and pull request of the checkout. `files` are the files of the unit and its steps; a null checkout has no gate and no pull request. */
export function factsIn(worktree: string | null, checkout: Checkout | null, unit: { isTicked: boolean; ids: readonly string[]; files: readonly string[]; isMerged?: boolean }): TaskFacts {
  const running = worktree === null ? new Set<string>() : runningIn(worktree)

  return {
    isTicked: unit.isTicked,
    isBuilding: unit.ids.some(id => running.has(id)),
    isReviewing: worktree !== null && checkout !== null && isReviewingIn(worktree),
    gate: gateStateOf(checkout),
    hasOpenRow: openRowsIn(checkout, unit.files).length > 0,
    isMerged: unit.isMerged === true || isPullMerged(checkout, null),
  }
}

/** What the board knows of one task or step of a plan an item registered: its tick, whether it is merged, on the remote-tracking branch of its base or by the recorded merge of its branch, which stands in for a tick that went with the worktree, the agents running on it, and the review gate and pull request of the branch that holds it. A task of no branch has no gate. */
export function factsFor({ item, progress }: BoardItem, unit: PlanTask): TaskFacts {
  const branch = item.kind === 'plan' ? branchOwning(item, unit) : null
  const tasks = progress?.tasks ?? []
  const ids = [unit.id, ...stepsOf(unit, tasks).map(step => step.id)]
  const checkout = checkoutOfBranch(branch)
  const isRecorded = isMergeRecorded(branch)
  const isMerged = progress?.merged.has(unit.id) === true || isRecorded || isPullMerged(checkout, branch?.pull ?? null)

  return factsIn(branch?.worktree ?? null, checkout, { isTicked: unit.done || isRecorded, ids, files: ids.flatMap(id => progress?.files.get(id) ?? []), isMerged })
}

/** What a unit of a registered plan still waits on: each dependency not ticked, unless the merge of its branch was recorded, and each ticked one on another branch whose review has not passed yet. A dependency of no branch needs only its tick. This is what `run_tasks` answers with and the Tasks tab shows. */
export function unmetDependencies(entry: BoardItem, plan: PlanItem, unit: PlanTask): string[] {
  const tasks = entry.progress?.tasks ?? []
  const own = branchOwning(plan, unit)

  return waitsFor(unit, tasks).flatMap(id => {
    const dependency = tasks.find(task => task.id === id)
    const branch = dependency === undefined ? null : branchOwning(plan, dependency)

    if (dependency === undefined || (!dependency.done && !isMergeRecorded(branch))) return [id]

    if (branch === null || branch.name === own?.name) return []

    return taskStatus(factsFor(entry, dependency)) === 'complete' ? [] : [`${id} until the review of ${branch.name} passed`]
  })
}
