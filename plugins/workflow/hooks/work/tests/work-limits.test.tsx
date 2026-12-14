import { expect, test as run } from 'claude-code/testing'

import type { Scope } from '../../../types'
import type { ActItem, PlanItem, WorkItem } from '../items/model'
import type { BoardItem, Checkout, Run } from '../state'
import { board } from '../state'
import { planTasks } from '../view/tasks-plan'
import { planWork, someRuns } from '../view/work-plan'
import type { PullView } from '../watch/model'
import { bareBranch, bareBranches, MERGED, planItem, planOf } from './items-kit'

const NONE = new Set<string>()
const NO_WORK: Scope = { kind: 'none' }
const NOTHING_WAITS = { count: 0, unowned: 0 }

/** What the Work tab is drawn from while no work is attached. */
function planUnattached() {
  return planWork(NO_WORK, NOTHING_WAITS)
}

/** A test of what the tab draws from a board that the test sets up, and that is left empty after it. */
function test(name: string, body: () => void) {
  run(name, () => {
    try {
      body()
    } finally {
      Object.assign(board, { checkouts: [], items: [], runs: new Map(), forge: new Map(), pullRequests: new Map(), watch: null })
    }
  })
}

/** A run that started at `startedAt` and ended at `endedAt`, or still runs when it has not ended. */
function runOf(agentId: string, startedAt: number, endedAt: number | null): Run {
  return { agentId, tier: 'junior', label: agentId, model: 'haiku', startedAt, endedAt, status: endedAt === null ? 'running' : 'completed', lastTool: null, checkout: null, isNamed: false, home: null }
}

/** A checkout of the repository `repo` on the branch `branch`. */
function checkoutOf(branch: string, repo = '/w/app', isCurrent = false): Checkout {
  return { path: `${repo}-${branch}`, repo, branch, head: 'abc', isCurrent, changed: 0, unpushed: 0, plan: null, records: { review: null, gate: null, decisions: [] } }
}

/** An item as the board holds it, this session's unless told otherwise, with nothing read of its tasks. */
function entryOf(item: WorkItem, isMine = true): BoardItem {
  return { repo: '/w/app', item, progress: null, refusals: [], isMine }
}

/** An act of this session on this branch, merged or not. */
function actOf(goal: string, isMerged: boolean): BoardItem {
  const item: ActItem = { kind: 'act', session: 's1', goal, issues: [], base: 'main', branch: bareBranch(`fix/${goal}`, isMerged ? { merged: MERGED } : {}), handedOffAt: null }

  return entryOf(item)
}

/** A plan of this session whose one branch is merged. */
function mergedPlanOf(at: number): PlanItem {
  return planOf(`done-${at}`, [bareBranch(`feat/done-${at}`, { merged: MERGED })])
}

/** A pull request the watch follows, which is red when it has a problem. */
function pullOf(number: number, problem: string | null): PullView {
  return { number, branch: `b${number}`, state: 'open', ci: null, openBotThreads: null, isConflicted: null, unhandled: 0, problem }
}

test('an agent at work is never the one left out of its list, and the finished ones left are the newest', () => {
  const finished = Array.from({ length: 8 }, (_, at) => runOf(`done${at}`, at, at + 1))
  const { runs, leftOut } = someRuns([runOf('working', 0, null), ...finished])

  expect(runs.map(run => run.agentId)).toEqual(['working', 'done7', 'done6', 'done5', 'done4', 'done3'])
  expect(leftOut).toBe(3)
})

test('the checkout the person is in and one with a failed CI are not left out of the other checkouts', () => {
  board.checkouts = [...Array.from({ length: 13 }, (_, at) => checkoutOf(`b${at}`)), checkoutOf('main', '/w/app', true)]
  board.pullRequests = new Map([['/w/app-b12', { number: 12, state: 'open', comments: 0, commit: 'abc', ci: 'failed' }]]) as typeof board.pullRequests

  const { checkouts, checkoutsLeftOut } = planUnattached()

  expect(checkouts).toHaveLength(12)
  expect(checkouts.map(line => line.name)).toEqual(expect.arrayContaining(['main', 'b12']))
  expect(checkoutsLeftOut).toBe(2)
})

test('a watched pull request that is red is not left out of the watch', () => {
  board.watch = { pulls: [...Array.from({ length: 9 }, (_, at) => pullOf(20 + at, null)), pullOf(29, 'cannot be read')], pending: 0, items: [], done: [], problems: [] }

  const watch = planUnattached().watch

  expect(watch?.pulls.map(pull => pull.number)).toContain(29)
  expect(watch?.pulls).toHaveLength(8)
})

test('a watched pull request kept after one in the middle is cut keeps the key of its own number', () => {
  board.watch = { pulls: [...Array.from({ length: 4 }, (_, at) => pullOf(20 + at, 'cannot be read')), pullOf(24, null), ...Array.from({ length: 4 }, (_, at) => pullOf(25 + at, 'cannot be read'))], pending: 0, items: [], done: [], problems: [] }

  const watch = planUnattached().watch

  expect(watch?.pulls.map(pull => pull.key)).toEqual(['pull-20', 'pull-21', 'pull-22', 'pull-23', 'pull-25', 'pull-26', 'pull-27', 'pull-28'])
})

test('a forge that cannot be read is not left out of the forge lines', () => {
  board.checkouts = Array.from({ length: 10 }, (_, at) => checkoutOf('main', `/w/repo${at}`))
  board.forge = new Map(board.checkouts.map((checkout, at) => [checkout.repo, at === 9 ? { kind: 'error' as const, forge: 'github' as const, message: 'no network' } : { kind: 'no-origin' as const }]))

  const { forge } = planUnattached()

  expect(forge).toHaveLength(8)
  expect(forge.some(line => line.tone === 'error')).toBe(true)
})

test('other work that is not merged is not left out of the list for work that is, and what is left out is counted', () => {
  const merged = Array.from({ length: 12 }, (_, at) => actOf(`done${at}`, true))

  board.items = [actOf('old', false), actOf('newer', false), ...merged]

  const { other } = planWork({ kind: 'item', repo: '/w/app', id: 'act:fix/old' }, NOTHING_WAITS)

  expect(other.items.map(item => item.name)).toEqual(expect.arrayContaining(['fix/newer']))
  expect(other.items).toHaveLength(12)
  expect(other.total).toBe(13)
  expect(other.itemsLeftOut).toBe(1)
})

test('the branches of a long stack that are not merged are drawn before the ones that are', () => {
  const branches = bareBranches(70, 'feat').map((branch, at) => (at < 65 ? { ...branch, merged: MERGED } : branch))

  board.items = [entryOf(planOf('long', branches))]

  const { attached } = planUnattached()
  const card = planWork({ kind: 'item', repo: '/w/app', id: 'plan:long' }, NOTHING_WAITS).attached
  const drawn = card?.sections.flatMap(section => section.groups.flatMap(group => (group.kind === 'one' ? [group.branch] : group.branches))).map(branch => branch.name)

  expect(attached).toBeNull()
  expect(drawn).toContain('feat/69')
  expect(drawn).toHaveLength(60)
  expect(card?.branchesLeftOut).toBe(10)
})

test('a plan that is not merged is not left out of the Tasks tab for plans that are', () => {
  board.items = [entryOf(planItem({ slug: 'older' })), entryOf(planItem({ slug: 'old' })), ...Array.from({ length: 8 }, (_, at) => entryOf(mergedPlanOf(at)))]

  const { own, leftOut } = planTasks(NONE)

  expect(own.map(block => block.name)).toEqual(expect.arrayContaining(['older', 'old']))
  expect(own).toHaveLength(8)
  expect(leftOut).toBe(2)
})

test('a plan of another session that is not merged is not left out of the Tasks tab for plans of this session that are', () => {
  board.items = [...Array.from({ length: 8 }, (_, at) => entryOf(mergedPlanOf(at))), entryOf(planItem({ slug: 'live', session: 's2' }), false)]

  const { own, others, leftOut } = planTasks(NONE)

  expect(others.map(block => block.name)).toEqual(['live'])
  expect(own).toHaveLength(7)
  expect(leftOut).toBe(1)
})
