import { expect, test } from 'claude-code/testing'

import type { EngineInterface } from 'claude-code'

import { GATE_RECORD, loadGateDigests } from '../gate/digest'
import { factsFor, isBranchPassed } from '../items/facts'
import type { PlanItem } from '../items/model'
import { progressOf } from '../items/progress'
import { taskStatus, type TaskFacts, type TaskStatus } from '../items/status'
import type { Freshness, GateRecord } from '../records'
import type { BoardItem, Checkout, Run } from '../state'
import { board } from '../state'
import { gateRow } from './status-kit'

const NONE: TaskFacts = { isTicked: false, isBuilding: false, isReviewing: false, gate: null, hasOpenRow: false, isMerged: false }
const WORKTREE = '/w/core'
const HEAD = 'c1'
const MERGED_PULL = { number: 3, state: 'merged', comments: 0, commit: HEAD, url: '', ci: null } as const
const PLAN = [
  '# P',
  '',
  '## Tasks',
  '',
  '- [x] **T1 — Core** — files: `src/a.ts`; done when: x',
  '- [ ] **T2 — Parts** — done when: y',
  '  - [x] **T2.1 — One** — files: `src/b.ts`; done when: y',
  '  - [ ] **T2.2 — Two** — files: `lib/c.ts`; done when: y',
].join('\n')

/** The status of facts that differ from "nothing is known" by these. */
const statusOf = (facts: Partial<TaskFacts>) => taskStatus({ ...NONE, ...facts })

test('a unit nothing is known of has not started, and its agent makes it working', () => {
  expect(statusOf({})).toBe('not-started')
  expect(statusOf({ isBuilding: true })).toBe('working')
})

test('a tick means work-complete, unless a gate is open on it', () => {
  expect(statusOf({ isTicked: true })).toBe('work-complete')
  expect(statusOf({ isTicked: true, gate: 'blocked' })).toBe('work-complete')
  expect(statusOf({ isTicked: true, gate: 'fixing' })).toBe('reviewing')
})

test('a ticked unit is reviewing while a reviewer runs or its gate is open', () => {
  expect(statusOf({ isTicked: true, isReviewing: true })).toBe('reviewing')

  for (const gate of ['ledger', 'fixing', 'verifying'] as const) expect(statusOf({ isTicked: true, gate })).toBe('reviewing')
})

test('a ticked unit is fixing when an open row of a fixing or blocked gate lies in its files, or its agent runs while the gate is open', () => {
  expect(statusOf({ isTicked: true, gate: 'fixing', hasOpenRow: true })).toBe('fixing')
  expect(statusOf({ isTicked: true, gate: 'blocked', hasOpenRow: true })).toBe('fixing')
  expect(statusOf({ isTicked: true, gate: 'ledger', hasOpenRow: true })).toBe('reviewing')
  expect(statusOf({ isTicked: true, gate: 'verifying', isBuilding: true })).toBe('fixing')
  expect(statusOf({ isTicked: true, gate: 'pass', isBuilding: true })).toBe('complete')
})

test('the first two lines need a tick: an unticked unit with an open gate is not reviewing or fixing', () => {
  expect(statusOf({ gate: 'fixing', hasOpenRow: true, isReviewing: true })).toBe('not-started')
  expect(statusOf({ gate: 'verifying', isBuilding: true })).toBe('working')
})

test('a ticked unit is complete once its branch passed the gate or its pull request merged, with the gate records gone', () => {
  expect(statusOf({ isTicked: true, gate: 'pass' })).toBe('complete')
  expect(statusOf({ isTicked: true, isMerged: true })).toBe('complete')
  expect(statusOf({ isMerged: true })).toBe('not-started')
})

test('a gate that passed and was opened again makes the unit reviewing again, merged or not', () => {
  expect(statusOf({ isTicked: true, gate: 'pass' })).toBe('complete')
  expect(statusOf({ isTicked: true, gate: 'ledger' })).toBe('reviewing')
  expect(statusOf({ isTicked: true, gate: 'ledger', isMerged: true })).toBe('reviewing')
})

/** A plan item on a branch holding T1 and T2, with the progress of `PLAN`. */
function entry(): BoardItem {
  const item: PlanItem = {
    kind: 'plan',
    session: 's1',
    slug: 'p',
    draft: '/w/.tasks/drafts/p/plan.md',
    issues: [],
    stacks: [{ name: 'Stack 1', base: 'main', branches: [{ name: 'core', tasks: ['T1', 'T2'], worktree: WORKTREE, pull: null }] }],
    approved: { digest: 'd', at: 'then' },
    handedOffAt: null,
  }

  return { item, progress: progressOf('p', [PLAN]), refusals: [], isMine: true }
}

/** What the board holds for the test checkout: the checkout of `branch` at `path`, whose gate is as given and counts as written by the gate tool unless `isWritten` says otherwise, running these agents. */
async function boardWith(gate: GateRecord | null, runs: Partial<Run>[] = [], { branch = 'core', path = WORKTREE, isWritten = true, freshness = 'current' as Freshness, head = HEAD as string | null, changed = 0 } = {}) {
  const digest = 'd'
  const kept = { version: 1, gates: isWritten ? [{ key: GATE_RECORD, branch, digest }] : [] }
  const checkout = { path, repo: '/w', branch, head, isCurrent: false, changed, unpushed: 0, plan: null, records: { review: null, gate: gate === null ? null : { ...gate, freshness, digest }, decisions: [] } } satisfies Checkout

  await loadGateDigests({ store: { get: async () => kept } } as unknown as EngineInterface, '/w')
  board.checkouts = [checkout]
  board.runs = new Map(runs.map((run, at) => [`a${at}`, { agentId: `a${at}`, tier: 'junior', label: 'T2.2 Two', model: 'm', startedAt: 0, endedAt: null, status: 'running', lastTool: null, checkout: WORKTREE, isNamed: true, home: null, ...run }]))
  board.pullRequests = new Map()
}

const GATE: GateRecord = { head: '', fingerprint: '', tree: null, at: '', kind: 'code', issue: null, state: 'fixing', rows: [gateRow('F1', 'src/b.ts', 'open')] }

test('the facts of a task with steps come from its steps: their agents, their files and the tick of the task itself', async () => {
  const unit = entry()
  const t2 = unit.progress?.tasks.find(task => task.id === 'T2')

  await boardWith(GATE, [{}])

  expect(t2 && factsFor(unit, t2)).toMatchObject({ isTicked: false, isBuilding: true, gate: 'fixing', hasOpenRow: true })
})

test('an open row counts for a unit whose files it lies in, and for no other', async () => {
  const unit = entry()
  const [t1, , one, two] = unit.progress?.tasks ?? []

  await boardWith(GATE)

  expect(one && factsFor(unit, one).hasOpenRow).toBe(true)
  expect(two && factsFor(unit, two).hasOpenRow).toBe(false)
  expect(t1 && factsFor(unit, t1).hasOpenRow).toBe(false)
  expect(one && taskStatus(factsFor(unit, one))).toBe('fixing')
  expect(two && taskStatus(factsFor(unit, two))).toBe('not-started')
})

test('a row put aside is no open row, and a merged pull request makes a ticked unit complete without gate records', async () => {
  const unit = entry()
  const one = unit.progress?.tasks.find(task => task.id === 'T2.1')

  await boardWith({ ...GATE, rows: [gateRow('F1', 'src/b.ts', 'deferred')] })
  expect(one && factsFor(unit, one).hasOpenRow).toBe(false)

  await boardWith(null)
  board.pullRequests = new Map([[WORKTREE, MERGED_PULL]])
  expect(one && taskStatus(factsFor(unit, one))).toBe('complete')
})

test('a unit of a plan counts as ticked when any copy of the plan has it ticked', () => {
  const unit = entry()
  const progress = progressOf('p', [PLAN, PLAN.replace('- [ ] **T2.2', '- [x] **T2.2')])

  expect(progress?.done).toBe(3)
  expect(unit.progress?.done).toBe(2)
  expect(progress?.files.get('T2.2')).toEqual(['lib/c.ts'])
})

/** The status of T1, ticked, on the checkout the last `boardWith` set up. */
function statusOfT1(): TaskStatus | null {
  const unit = entry()
  const one = unit.progress?.tasks.find(task => task.id === 'T1')

  return one === undefined ? null : taskStatus(factsFor(unit, one))
}

test('a pass counts only when the gate tool wrote it, for code, and while it still covers the tree', async () => {
  await boardWith({ ...GATE, state: 'pass', rows: [] })
  expect(statusOfT1()).toBe('complete')

  await boardWith({ ...GATE, state: 'pass', rows: [] }, [], { isWritten: false })
  expect(statusOfT1()).toBe('work-complete')

  await boardWith({ ...GATE, state: 'pass', rows: [], kind: 'plan' })
  expect(statusOfT1()).toBe('work-complete')

  await boardWith({ ...GATE, state: 'pass', rows: [] }, [], { freshness: 'stale' })
  expect(statusOfT1()).toBe('work-complete')

  await boardWith({ ...GATE, state: 'ledger', rows: [], kind: 'plan' })
  expect(statusOfT1()).toBe('reviewing')
})

test('the gate and pull request of a worktree count for a branch only while that branch is checked out at exactly its worktree', async () => {
  await boardWith({ ...GATE, state: 'pass', rows: [] }, [], { branch: 'zzz' })
  board.pullRequests = new Map([[WORKTREE, MERGED_PULL]])
  expect(statusOfT1()).toBe('work-complete')

  await boardWith({ ...GATE, state: 'pass', rows: [] }, [], { path: '/w' })
  expect(statusOfT1()).toBe('work-complete')
})

test('a branch is through its review when its gate passed, its pull request merged or all its tasks are merged', async () => {
  const unit = entry()
  const branch = unit.item.kind === 'plan' ? unit.item.stacks[0]?.branches[0] : undefined

  if (branch === undefined) throw new Error('no branch')

  await boardWith(null)
  expect(isBranchPassed(unit, branch)).toBe(false)
  expect(isBranchPassed({ ...unit, progress: progressOf('p', [PLAN], [PLAN]) }, branch)).toBe(false)
  expect(isBranchPassed({ ...unit, progress: progressOf('p', [PLAN], [PLAN.replace('- [ ] **T2 —', '- [x] **T2 —')]) }, branch)).toBe(true)

  await boardWith({ ...GATE, state: 'pass', rows: [] })
  expect(isBranchPassed(unit, branch)).toBe(true)
})

test('a merged pull request counts only for what it holds: another commit or uncommitted changes make the work not complete again', async () => {
  const unit = entry()
  const one = unit.progress?.tasks.find(task => task.id === 'T2.1')
  const branch = unit.item.kind === 'plan' ? unit.item.stacks[0]?.branches[0] : undefined
  const statusAt = async (options: Parameters<typeof boardWith>[2], commit = HEAD) => {
    await boardWith(null, [], options)
    board.pullRequests = new Map([[WORKTREE, { ...MERGED_PULL, commit }]])

    return one && taskStatus(factsFor(unit, one))
  }

  if (branch === undefined) throw new Error('no branch')

  expect(await statusAt({})).toBe('complete')
  expect(isBranchPassed(unit, branch)).toBe(true)
  expect(await statusAt({}, 'older')).toBe('work-complete')
  expect(isBranchPassed(unit, branch)).toBe(false)
  expect(await statusAt({ changed: 2 })).toBe('work-complete')
  expect(isBranchPassed(unit, branch)).toBe(false)
  expect(await statusAt({ head: null })).toBe('work-complete')
})
