import { waitingInReview } from '../inbox/collect'
import { branchesOf, REVIEW_TASK } from '../items/checks'
import { branchOwning, checkoutOfBranch, factsFor, factsIn, hasPassed, isBranchPassed, stepsOf, unmetDependencies } from '../items/facts'
import type { PlanItem, WorkBranch } from '../items/model'
import { taskStatus } from '../items/status'
import type { BoardItem, Checkout, PlanProgress, PlanTask } from '../state'
import { board, checkoutAt } from '../state'
import { waitsFor } from '../tasks/waves'
import { type Row, type ReviewLine, drawReview, drawRow, runFor } from './task-row'
import { type Elements, runsIn } from './shared'

const NO_BRANCH = 'No branch'
const OTHER_SESSIONS = 'Other sessions'
const NO_COPY = 'No copy of its plan.md was found.'
const EMPTY = 'No worktree has a plan. Write one with workflow:plan-first.'

/** A registered plan as the board holds it: the item, its tasks and whether this session owns it. */
type Registered = { entry: BoardItem; plan: PlanItem; tasks: readonly PlanTask[]; isDim: boolean }

/** The unit's agent: the last run under its ID in the worktree of its branch. */
function runIn(worktree: string | null, task: PlanTask) {
  return worktree === null ? null : runFor(task, runsIn(checkoutAt(worktree)?.path ?? worktree))
}

/** The rows of a task of a registered plan and of its steps. */
function registeredRows({ entry, plan, tasks, isDim }: Registered, task: PlanTask, indent: string): Row[] {
  const worktree = branchOwning(plan, task)?.worktree ?? null
  const row = (unit: PlanTask, at: string): Row => ({
    task: unit,
    status: taskStatus(factsFor(entry, unit)),
    waits: unmetDependencies(entry, plan, unit),
    steps: stepsOf(unit, tasks),
    run: runIn(worktree, unit),
    key: `task-${plan.slug}-${unit.id}`,
    indent: at,
    isDim,
  })

  return [row(task, indent), ...stepsOf(task, tasks).map(step => row(step, `${indent}  `))]
}

/** The Review line of a registered plan: the branches through their review, and the findings that wait on the person in any of their worktrees. */
function registeredReview({ entry, plan, isDim }: Registered, review: PlanTask): ReviewLine {
  const branches = branchesOf(plan.stacks)
  const checkouts = new Set(branches.flatMap(branch => checkoutOfBranch(branch) ?? []))

  return {
    isTicked: review.done,
    passed: branches.filter(branch => isBranchPassed(entry, branch)).length,
    total: branches.length,
    onYou: [...checkouts].reduce((sum, checkout) => sum + waitingInReview(checkout), 0),
    key: `review-${plan.slug}`,
    indent: '  ',
    isDim,
  }
}

/** The branch line and the rows of its tasks. */
function branchLines(elements: Elements, registered: Registered, branch: WorkBranch, indent: string) {
  const { Text } = elements
  const tasks = registered.tasks.filter(task => task.parent === null && branch.tasks.includes(task.id))

  return [
    <Text key={`branch-${registered.plan.slug}-${branch.name}`} bold={!registered.isDim} dimColor={registered.isDim}>{`${indent}${branch.name}`}</Text>,
    ...tasks.flatMap(task => registeredRows(registered, task, `${indent}  `).map(row => drawRow(elements, row))),
  ]
}

/** A line for each copy of a plan that was left out, with the reason. */
function refusalLines({ Text }: Elements, { refusals }: BoardItem, slug: string) {
  return refusals.map(reason => (
    <Text key={`refused-${slug}-${reason}`} dimColor>{`  ${reason}`}</Text>
  ))
}

/** A registered plan no copy of which could be read: its slug, a line saying so, and why each copy was left out. */
function missingBlock(elements: Elements, entry: BoardItem, plan: PlanItem) {
  const { Box, Text } = elements

  return (
    <Box key={`plan-${plan.slug}`} flexDirection="column" marginBottom={1}>
      <Text bold dimColor={!entry.isMine}>{plan.slug}</Text>
      <Text dimColor>{`  ${NO_COPY}`}</Text>
      {refusalLines(elements, entry, plan.slug)}
    </Box>
  )
}

/** One registered plan: its slug and count of complete tasks, each stack's branches with their tasks, the tasks no branch holds, and the Review line. */
function registeredBlock(elements: Elements, entry: BoardItem) {
  const { Box, Text } = elements
  const { item, progress } = entry

  if (item.kind !== 'plan') return null

  if (progress === null) return missingBlock(elements, entry, item)

  const registered: Registered = { entry, plan: item, tasks: progress.tasks, isDim: !entry.isMine }
  const tops = progress.tasks.filter(task => task.parent === null && task.id !== REVIEW_TASK)
  const review = progress.tasks.find(task => task.id === REVIEW_TASK)
  const complete = tops.filter(task => taskStatus(factsFor(entry, task)) === 'complete').length
  const isStacked = item.stacks.length > 1
  const orphans = tops.filter(task => branchOwning(item, task) === null)
  const indent = isStacked ? '    ' : '  '

  return (
    <Box key={`plan-${item.slug}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold dimColor={registered.isDim}>{item.slug}</Text>
        <Text dimColor>{` · ${complete}/${tops.length} complete${item.approved === null ? ' · draft' : ''}`}</Text>
      </Box>
      {refusalLines(elements, entry, item.slug)}
      {item.stacks.map(stack => (
        <Box key={`stack-${item.slug}-${stack.name}`} flexDirection="column">
          {isStacked && <Text dimColor>{`  ${stack.name} · on ${stack.base}`}</Text>}
          {stack.branches.flatMap(branch => branchLines(elements, registered, branch, indent))}
        </Box>
      ))}
      {orphans.length > 0 && item.stacks.length > 0 && <Text dimColor>{`  ${NO_BRANCH}`}</Text>}
      {orphans.flatMap(task => registeredRows(registered, task, '  ').map(row => drawRow(elements, row)))}
      {review !== undefined && drawReview(elements, registeredReview(registered, review))}
    </Box>
  )
}

/** The rows of a task of a plan that is not registered, and of its steps, read from the checkout the plan is in. */
function checkoutRows(checkout: Checkout, task: PlanTask, { tasks, files }: PlanProgress): Row[] {
  const runs = runsIn(checkout.path)
  const row = (unit: PlanTask, indent: string): Row => {
    const steps = stepsOf(unit, tasks)
    const ids = [unit.id, ...steps.map(step => step.id)]

    return {
      task: unit,
      status: taskStatus(factsIn(checkout.path, checkout, { isTicked: unit.done, ids, files: ids.flatMap(id => files.get(id) ?? []) })),
      waits: waitsFor(unit, tasks).filter(id => tasks.find(other => other.id === id)?.done === false),
      steps,
      run: runFor(unit, runs),
      key: `task-${checkout.path}-${unit.id}`,
      indent,
      isDim: false,
    }
  }

  return [row(task, '  '), ...stepsOf(task, tasks).map(step => row(step, '    '))]
}

/** A plan that is not registered, drawn from the worktree it is in. */
function checkoutBlock(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements
  const plan = checkout.plan

  if (plan === null) return null

  const review = plan.tasks.find(task => task.id === REVIEW_TASK)
  const tops = plan.tasks.filter(task => task.parent === null && task.id !== REVIEW_TASK)
  const line: ReviewLine = {
    isTicked: review?.done === true,
    passed: hasPassed(checkout) ? 1 : 0,
    total: 1,
    onYou: waitingInReview(checkout),
    key: `review-${checkout.path}`,
    indent: '  ',
    isDim: false,
  }

  return (
    <Box key={`plan-${checkout.path}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold={checkout.isCurrent}>{checkout.branch ?? '(detached HEAD)'}</Text>
        <Text dimColor>{`  ${plan.slug} · ${plan.done}/${plan.total}`}</Text>
      </Box>
      {tops.flatMap(task => checkoutRows(checkout, task, plan).map(row => drawRow(elements, row)))}
      {review !== undefined && drawReview(elements, line)}
    </Box>
  )
}

/** The Tasks tab: the plans this session registered, then the plans of worktrees that are not registered, then the plans of other sessions. */
export function drawTasks(elements: Elements) {
  const { Box, Text } = elements
  const plans = board.items.filter(entry => entry.item.kind === 'plan')
  const held = new Set(board.items.flatMap(({ item }) => (item.kind === 'plan' ? branchesOf(item.stacks).flatMap(branch => (branch.worktree === null ? [] : [`${branch.worktree}\n${item.slug}`])) : [])))
  const loose = board.checkouts.filter(checkout => checkout.plan !== null && !held.has(`${checkout.path}\n${checkout.plan.slug}`))
  const others = plans.filter(entry => !entry.isMine)
  const own = plans.filter(entry => entry.isMine)

  return (
    <Box flexDirection="column">
      {own.length + loose.length + others.length === 0 && <Text dimColor>{EMPTY}</Text>}
      {own.map(entry => registeredBlock(elements, entry))}
      {loose.map(checkout => checkoutBlock(elements, checkout))}
      {others.length > 0 && <Text bold dimColor>{OTHER_SESSIONS}</Text>}
      {others.map(entry => registeredBlock(elements, entry))}
    </Box>
  )
}
