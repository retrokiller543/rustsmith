import { waitingInReview } from '../inbox/collect'
import { branchesOf, REVIEW_TASK } from '../items/checks'
import { branchOwning, checkoutOfBranch, factsFor, factsIn, hasPassed, isBranchPassed, itemStage, openFirst, openRowsIn, stepsOf, unmetDependencies } from '../items/facts'
import type { PlanItem, WorkBranch } from '../items/model'
import { type TaskStatus, taskStatus } from '../items/status'
import type { GateRow } from '../records'
import type { BoardItem, Checkout, PlanTask, Run } from '../state'
import { board, checkoutAt } from '../state'
import { waitsFor, wavesOf } from '../tasks/waves'
import { type Row, runFor } from './task-row'
import { keepFirst, runsIn, uniqueKeys } from './shared'

/** How many plans, rows of tasks in all, waves, task IDs in a wave and open gate rows named on a task the tab draws; the rest is counted. The engine refuses a drawing of more than 100,000 characters. */
export const LIMITS = { plans: 8, rows: 150, waves: 24, ids: 16, fixes: 4 }

/** What the Review line shows: whether it is ticked, how many branches passed their gate of how many, and how many findings wait on the person. */
export type ReviewLine = { isTicked: boolean; passed: number; total: number; onYou: number }

/** A branch of a plan with its rows. A branch with a title can be folded once everything in it is complete. */
export type BranchBlock = { key: string; title: string | null; rows: Row[]; done: number; total: number; isFoldable: boolean }

/** A stack of a plan, or the tasks no branch holds, with a heading when there is one to show. */
export type Section = { key: string; heading: string | null; branches: BranchBlock[] }

/** A wave: its number, the IDs of its tasks as many as are drawn and how many are not, the status that stands for it, and how many of its tasks are complete of how many. */
export type WaveLine = { key: string; number: number; ids: string[]; more: number; status: TaskStatus; done: number; total: number }

/** One plan as the tab draws it. A plan no copy of which could be read has no progress, and says why in its notes. */
export type PlanBlock = {
  key: string
  issue: string | null
  name: string
  detail: string
  isDim: boolean
  notes: string[]
  progress: { done: number; total: number } | null
  sections: Section[]
  waves: WaveLine[]
  wavesLeftOut: number
  review: ReviewLine | null
  leftOut: number
}

/** Every plan the tab draws, in the three groups it draws them in, and how many plans were left out. */
export type TasksPlan = { own: PlanBlock[]; loose: PlanBlock[]; others: PlanBlock[]; leftOut: number }

/** What a unit's row is made of: what is read from the board. */
type Reading = Pick<Row, 'status' | 'waits' | 'run' | 'fixes'>

/** The place a plan is drawn from: its key, whether it is dimmed, and how a unit of it is read. */
type Place = { key: string; isDim: boolean; read: (unit: PlanTask) => Reading }

/** What a plan says when no copy of it could be read. */
export const NO_COPY = 'No copy of its plan.md was found.'
const NO_BRANCH = 'No branch'

/** The prefix of the keys of branches in the state of what is unfolded. */
export const FOLD_PREFIX = 'tasks-fold:'

/** The key a branch is kept under in the state of what is unfolded. */
export function foldKey(branch: Pick<BranchBlock, 'key'>): string {
  return `${FOLD_PREFIX}${branch.key}`
}

/** Whether a branch draws its rows: all but a finished branch that has not been unfolded. */
export function isBranchOpen(branch: Pick<BranchBlock, 'key' | 'isFoldable'>, unfolded: ReadonlySet<string>): boolean {
  return !branch.isFoldable || unfolded.has(foldKey(branch))
}

/** The agent of a unit: the last run under its ID in the worktree of its branch. */
function runIn(worktree: string | null, task: PlanTask): Run | null {
  return worktree === null ? null : runFor(task, runsIn(checkoutAt(worktree)?.path ?? worktree))
}

/** The rules, or else the IDs, of open gate rows, each once; the first few and a count of the rest. */
function namesOf(rows: readonly GateRow[]): string[] {
  const names = [...new Set(rows.map(row => row.rule ?? row.id))]

  return names.length > LIMITS.fixes ? [...names.slice(0, LIMITS.fixes), `+${names.length - LIMITS.fixes}`] : names
}

/** The rows of a top-level task and of its steps. */
function rowsOf(place: Place, tasks: readonly PlanTask[], task: PlanTask): Row[] {
  const row = (unit: PlanTask, indent: string): Row => ({ task: unit, ...place.read(unit), key: `${place.key}-${unit.id}`, indent, isDim: place.isDim })

  return [row(task, '  '), ...stepsOf(task, tasks).map(step => row(step, '    '))]
}

/** A branch with the rows of these tasks. */
function branchBlock(place: Place, tasks: readonly PlanTask[], name: string | null, among: readonly PlanTask[]): BranchBlock {
  const made = among.flatMap(task => rowsOf(place, tasks, task))
  const keys = uniqueKeys(made.map(row => row.key))
  const rows = made.map((row, at) => ({ ...row, key: keys[at] ?? row.key }))
  const done = rows.filter(row => row.status === 'complete').length

  return { key: place.key, title: name, rows, done, total: rows.length, isFoldable: name !== null && rows.length > 0 && done === rows.length }
}

/** The waves of a plan with what each stands at: complete when all of its tasks are, else the most active status among them, and not started when none is active. */
function wavesIn(key: string, tasks: readonly PlanTask[], statuses: ReadonlyMap<string, TaskStatus>): { waves: WaveLine[]; leftOut: number } {
  const all = wavesOf(tasks)
  const order: TaskStatus[] = ['fixing', 'working', 'reviewing', 'work-complete']

  const lines = all.slice(0, LIMITS.waves).map((ids, at): WaveLine => {
    const own = ids.map(id => statuses.get(id) ?? 'not-started')
    const done = own.filter(status => status === 'complete').length
    const active = order.find(status => own.includes(status))
    const status: TaskStatus = done === own.length ? 'complete' : (active ?? 'not-started')

    return { key: `${key}-wave-${at + 1}`, number: at + 1, ids: ids.slice(0, LIMITS.ids), more: Math.max(0, ids.length - LIMITS.ids), status, done, total: own.length }
  })

  return { waves: lines, leftOut: all.length - lines.length }
}

/** The plan with at most `budget.rows` rows kept, in order; the rest is counted. Only the rows of branches that are drawn open are charged and counted. */
function capped(block: PlanBlock, budget: { rows: number }, unfolded: ReadonlySet<string>): PlanBlock {
  let leftOut = 0

  const sections = block.sections.map(section => ({
    ...section,
    branches: section.branches.map(branch => {
      const kept = branch.rows.slice(0, Math.max(0, budget.rows))

      if (!isBranchOpen(branch, unfolded)) return branch

      budget.rows -= kept.length
      leftOut += branch.rows.length - kept.length

      return { ...branch, rows: kept }
    }),
  }))

  return { ...block, sections, leftOut }
}

/** Whether a task is a line of the plan to build, and not the Review line. */
export function isUnit(task: PlanTask): boolean {
  return task.parent === null && task.id !== REVIEW_TASK
}

/** How many of a plan's tasks are ticked and how many it has, counting the lines of the plan to build and not their steps or the Review line; null without a plan or any such task. */
export function taskCount(progress: { tasks: readonly PlanTask[] } | null): { done: number; total: number } | null {
  const units = (progress?.tasks ?? []).filter(isUnit)

  return units.length === 0 ? null : { done: units.filter(task => task.done).length, total: units.length }
}

/** The Review line of a registered plan: the branches through their review, and the findings that wait on the person in any of their worktrees. */
function registeredReview(entry: BoardItem, plan: PlanItem, review: PlanTask): ReviewLine {
  const branches = branchesOf(plan.stacks)
  const checkouts = new Set(branches.flatMap(branch => checkoutOfBranch(branch) ?? []))

  return {
    isTicked: review.done,
    passed: branches.filter(branch => isBranchPassed(entry, branch)).length,
    total: branches.length,
    onYou: [...checkouts].reduce((sum, checkout) => sum + waitingInReview(checkout), 0),
  }
}

/** A block with these parts and the waves of its tasks. */
function blockOf(place: Place, parts: Pick<PlanBlock, 'issue' | 'name' | 'detail' | 'sections' | 'review'>, tasks: readonly PlanTask[]): PlanBlock {
  const units = tasks.filter(isUnit)
  const rows = parts.sections.flatMap(section => section.branches.flatMap(branch => branch.rows))
  const statuses = new Map(rows.filter(row => row.task.parent === null).map(row => [row.task.id, row.status] as const))
  const { waves, leftOut } = wavesIn(place.key, tasks, statuses)
  const done = [...statuses.values()].filter(status => status === 'complete').length

  return { key: place.key, isDim: place.isDim, notes: [], progress: { done, total: units.length }, waves, wavesLeftOut: leftOut, leftOut: 0, ...parts }
}

/** A plan an item registered: its stacks with their branches, the tasks no branch holds, its waves and its Review line. A plan no copy of which could be read says so, and why each copy was left out. */
function registeredBlock(entry: BoardItem, key: string): PlanBlock | null {
  const { item, progress } = entry
  const isDim = !entry.isMine

  if (item.kind !== 'plan') return null

  const parts = { issue: item.issues[0] ?? null, name: item.slug, detail: item.approved === null ? 'draft' : '' }

  if (progress === null) return { key, isDim, notes: [NO_COPY, ...entry.refusals], progress: null, sections: [], waves: [], wavesLeftOut: 0, review: null, leftOut: 0, ...parts }

  const { tasks } = progress
  const read = (unit: PlanTask): Reading => {
    const branch = branchOwning(item, unit)
    const status = taskStatus(factsFor(entry, unit))
    const files = [unit, ...stepsOf(unit, tasks)].flatMap(one => progress.files.get(one.id) ?? [])

    return { status, waits: unmetDependencies(entry, item, unit), run: runIn(branch?.worktree ?? null, unit), fixes: status === 'fixing' ? namesOf(openRowsIn(checkoutOfBranch(branch), files)) : [] }
  }

  const place: Place = { key, isDim, read }
  const tops = tasks.filter(isUnit)
  const review = tasks.find(task => task.id === REVIEW_TASK)
  const isStacked = item.stacks.length > 1
  const orphans = tops.filter(task => branchOwning(item, task) === null)

  const sectionKeys = uniqueKeys([...item.stacks.map(stack => `${key}-${stack.name}`), `${key}-no-branch`])

  const stacks = item.stacks.map((stack, at): Section => ({
    key: sectionKeys[at] ?? `${key}-stack-${at}`,
    heading: isStacked ? `${stack.name} · on ${stack.base}` : null,
    branches: stack.branches.map((branch: WorkBranch) => branchBlock({ ...place, key: `${key}:${branch.name}` }, tasks, branch.name, tops.filter(task => branch.tasks.includes(task.id)))),
  }))

  const loose: Section[] = orphans.length === 0 ? [] : [{ key: sectionKeys[item.stacks.length] ?? `${key}-no-branch`, heading: item.stacks.length > 0 ? NO_BRANCH : null, branches: [branchBlock({ ...place, key: `${key}::none` }, tasks, null, orphans)] }]

  return { ...blockOf(place, { ...parts, sections: [...stacks, ...loose], review: review === undefined ? null : registeredReview(entry, item, review) }, tasks), notes: [...entry.refusals] }
}

/** A plan that is not registered, drawn from the worktree it is in: its rows, its waves and its Review line. */
function checkoutBlock(checkout: Checkout): PlanBlock | null {
  const plan = checkout.plan

  if (plan === null) return null

  const { tasks, files } = plan
  const runs = runsIn(checkout.path)
  const key = `plan-${checkout.path}`

  const read = (unit: PlanTask): Reading => {
    const own = [unit, ...stepsOf(unit, tasks)]
    const named = own.flatMap(one => files.get(one.id) ?? [])
    const status = taskStatus(factsIn(checkout.path, checkout, { isTicked: unit.done, ids: own.map(one => one.id), files: named }))

    return { status, waits: waitsFor(unit, tasks).filter(id => tasks.find(other => other.id === id)?.done === false), run: runFor(unit, runs), fixes: status === 'fixing' ? namesOf(openRowsIn(checkout, named)) : [] }
  }

  const place: Place = { key, isDim: false, read }
  const review = tasks.find(task => task.id === REVIEW_TASK)
  const line = review === undefined ? null : { isTicked: review.done, passed: hasPassed(checkout) ? 1 : 0, total: 1, onYou: waitingInReview(checkout) }
  const sections: Section[] = [{ key: `${key}-rows`, heading: null, branches: [branchBlock({ ...place, key: `${key}-rows` }, tasks, null, tasks.filter(isUnit))] }]

  return blockOf(place, { issue: null, name: checkout.branch ?? '(detached HEAD)', detail: plan.slug, sections, review: line }, tasks)
}

/** Whose plan a block is: one this session registered, one of a worktree nothing registered, or one of another session. */
type PlanGroup = 'own' | 'loose' | 'others'

/** What the Tasks tab draws, read from the board: the plans this session registered, the plans of worktrees that are not registered, and the plans of other sessions. This session's plans come newest first, the newest that is not merged at the top. At most `LIMITS.plans` plans, those not merged before those that are, and `LIMITS.rows` rows of tasks in branches that are drawn open are kept; the rest is counted. */
export function planTasks(unfolded: ReadonlySet<string>): TasksPlan {
  const plans = board.items.filter(entry => entry.item.kind === 'plan')
  const held = new Set(plans.flatMap(({ item }) => (item.kind === 'plan' ? branchesOf(item.stacks).flatMap(branch => (branch.worktree === null ? [] : [`${branch.worktree}\n${item.slug}`])) : [])))
  const keys = uniqueKeys(plans.map(({ item }) => `plan-${item.kind === 'plan' ? item.slug : ''}`))
  const registered = plans.map((entry, at) => ({ entry, block: registeredBlock(entry, keys[at] ?? `plan-${at}`) }))
  const mine = openFirst(registered.filter(({ entry }) => entry.isMine), ({ entry }) => itemStage(entry) !== 'merged')
  const live = (group: PlanGroup) => ({ entry, block }: { entry: BoardItem; block: PlanBlock | null }) => (block === null ? [] : [{ block, group, isMerged: itemStage(entry) === 'merged' }])
  const own = mine.flatMap(live('own'))
  const others = registered.filter(({ entry }) => !entry.isMine).flatMap(live('others'))
  const loose = board.checkouts.filter(checkout => checkout.plan !== null && !held.has(`${checkout.path}\n${checkout.plan.slug}`)).flatMap(checkout => checkoutBlock(checkout) ?? []).map(block => ({ block, group: 'loose' as const, isMerged: false }))
  const budget = { rows: LIMITS.rows }
  const every = [...own, ...loose, ...others]
  const kept = keepFirst(every, LIMITS.plans, ({ isMerged }) => (isMerged ? 1 : 0))
  const take = (group: PlanGroup) => kept.filter(one => one.group === group).map(({ block }) => capped(block, budget, unfolded))

  return { own: take('own'), loose: take('loose'), others: take('others'), leftOut: every.length - kept.length }
}
