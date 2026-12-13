import { expect, test as run } from 'claude-code/testing'

import type { ActItem } from '../items/model'
import type { BoardItem, Checkout, Run } from '../state'
import { board } from '../state'
import { planTasks } from '../view/tasks-plan'
import { planWork, someRuns } from '../view/work-plan'
import type { PullView } from '../watch/model'
import { planItem } from './items-kit'

const NONE = new Set<string>()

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

/** An act of this session on this branch, merged or not. */
function actOf(goal: string, isMerged: boolean): BoardItem {
  const item: ActItem = { kind: 'act', session: 's1', goal, issues: [], base: 'main', branch: { name: `fix/${goal}`, tasks: [], worktree: null, pull: null, ...(isMerged ? { merged: 'abc' } : {}) }, handedOffAt: null }

  return { item, progress: null, refusals: [], isMine: true }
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

  const { checkouts, checkoutsLeftOut } = planWork(NONE)

  expect(checkouts).toHaveLength(12)
  expect(checkouts.map(line => line.name)).toEqual(expect.arrayContaining(['main', 'b12']))
  expect(checkoutsLeftOut).toBe(2)
})

test('a watched pull request that is red is not left out of the watch', () => {
  board.watch = { pulls: [...Array.from({ length: 9 }, (_, at) => pullOf(20 + at, null)), pullOf(29, 'cannot be read')], pending: 0, items: [], done: [], problems: [] }

  const watch = planWork(NONE).watch

  expect(watch?.pulls.map(pull => pull.number)).toContain(29)
  expect(watch?.pulls).toHaveLength(8)
})

test('a watched pull request kept after one in the middle is cut keeps the key of its own number', () => {
  board.watch = { pulls: [...Array.from({ length: 4 }, (_, at) => pullOf(20 + at, 'cannot be read')), pullOf(24, null), ...Array.from({ length: 4 }, (_, at) => pullOf(25 + at, 'cannot be read'))], pending: 0, items: [], done: [], problems: [] }

  const watch = planWork(NONE).watch

  expect(watch?.pulls.map(pull => pull.key)).toEqual(['pull-20', 'pull-21', 'pull-22', 'pull-23', 'pull-25', 'pull-26', 'pull-27', 'pull-28'])
})

test('a forge that cannot be read is not left out of the forge lines', () => {
  board.checkouts = Array.from({ length: 10 }, (_, at) => checkoutOf('main', `/w/repo${at}`))
  board.forge = new Map(board.checkouts.map((checkout, at) => [checkout.repo, at === 9 ? { kind: 'error' as const, forge: 'github' as const, message: 'no network' } : { kind: 'no-origin' as const }]))

  const { forge } = planWork(NONE)

  expect(forge).toHaveLength(8)
  expect(forge.some(line => line.tone === 'error')).toBe(true)
})

test('an item that is not merged is not left out for items that are', () => {
  const merged = Array.from({ length: 12 }, (_, at) => actOf(`done${at}`, true))

  board.items = [actOf('old', false), actOf('newer', false), ...merged]

  const { own, itemsLeftOut } = planWork(NONE)

  expect(own.map(card => card.name)).toEqual(expect.arrayContaining(['old', 'newer']))
  expect(own).toHaveLength(12)
  expect(itemsLeftOut).toBe(2)
})

test('the branches of a long stack that are not merged are drawn before the ones that are', () => {
  const names = Array.from({ length: 70 }, (_, at) => `feat/${at}`)
  const stack = { name: 'Stack 1', base: 'main', branches: names.map((name, at) => ({ name, tasks: [], worktree: null, pull: null, ...(at < 65 ? { merged: 'abc' } : {}) })) }

  board.items = [{ item: planItem({ slug: 'long', stacks: [stack] }), progress: null, refusals: [], isMine: true }]

  const [card] = planWork(NONE).own
  const drawn = card?.sections.flatMap(section => section.groups.flatMap(group => (group.kind === 'one' ? [group.branch] : group.branches))).map(branch => branch.name)

  expect(drawn).toContain('feat/69')
  expect(drawn).toHaveLength(60)
  expect(card?.branchesLeftOut).toBe(10)
})

test('a plan that is not merged is not left out of the Tasks tab for plans that are', () => {
  const merged = (at: number) => planItem({ slug: `done-${at}`, stacks: [{ name: 'Stack 1', base: 'main', branches: [{ name: `feat/done-${at}`, tasks: [], worktree: null, pull: null, merged: 'abc' }] }] })
  const entry = (item: ReturnType<typeof planItem>): BoardItem => ({ item, progress: null, refusals: [], isMine: true })

  board.items = [entry(planItem({ slug: 'older' })), entry(planItem({ slug: 'old' })), ...Array.from({ length: 8 }, (_, at) => entry(merged(at)))]

  const { own, leftOut } = planTasks(NONE)

  expect(own.map(block => block.name)).toEqual(expect.arrayContaining(['older', 'old']))
  expect(own).toHaveLength(8)
  expect(leftOut).toBe(2)
})

test('a plan of another session that is not merged is not left out of the Tasks tab for plans of this session that are', () => {
  const merged = (at: number) => planItem({ slug: `done-${at}`, stacks: [{ name: 'Stack 1', base: 'main', branches: [{ name: `feat/done-${at}`, tasks: [], worktree: null, pull: null, merged: 'abc' }] }] })
  const entry = (item: ReturnType<typeof planItem>, isMine: boolean): BoardItem => ({ item, progress: null, refusals: [], isMine })

  board.items = [...Array.from({ length: 8 }, (_, at) => entry(merged(at), true)), entry(planItem({ slug: 'live', session: 's2' }), false)]

  const { own, others, leftOut } = planTasks(NONE)

  expect(others.map(block => block.name)).toEqual(['live'])
  expect(own).toHaveLength(7)
  expect(leftOut).toBe(1)
})
