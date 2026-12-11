import { expect, test } from 'claude-code/testing'

import type { PlanTask } from '../state'
import type { BriefInput } from '../tasks/brief'
import { agentFor, branchOf, briefFor, descriptionFor } from '../tasks/brief'

const PLAN = '/w/docs/plans/p/plan.md'

const task = (id: string, title: string, parent: string | null = null): PlanTask => ({
  id,
  title,
  done: false,
  tier: 'junior',
  dependsOn: [],
  parent,
})

const input = (overrides: Partial<BriefInput>): BriefInput => ({
  planPath: PLAN,
  worktree: '/w',
  branch: null,
  unit: task('T2', 'Show the wave'),
  parent: null,
  notes: null,
  ...overrides,
})

test('each tier runs its implementer agent', () => {
  expect(agentFor('junior')).toEqual('workflow:junior-implementer')
  expect(agentFor('standard')).toEqual('workflow:implementer')
  expect(agentFor('senior')).toEqual('workflow:senior-implementer')
})

test('a description is the title, the ID without a title, and a long title cut short', () => {
  expect(descriptionFor(task('T3', 'Parse the plan'))).toEqual('Parse the plan')
  expect(descriptionFor(task('T3', ''))).toEqual('T3')
  expect(descriptionFor(task('T3', 'a'.repeat(60)))).toEqual('a'.repeat(49) + '…')
})

test('the branch is read from the Branch line outside code fences', () => {
  expect(branchOf('# P\n\n**Branch:** feat/20/24-task-waves\n')).toEqual('feat/20/24-task-waves')
  expect(branchOf('# P')).toBeNull()
  expect(branchOf('```\n**Branch:** x\n```')).toBeNull()
})

test("a task's brief names the plan, the worktree and the task", () => {
  const brief = briefFor(input({ branch: 'feat/x', unit: task('T2', 'Show the wave') }))

  expect(brief).toEqual(
    "Build T2 of the plan /w/docs/plans/p/plan.md.\n\n**Branch:** feat/x\n**Worktree:** /w\n**Plan:** /w/docs/plans/p/plan.md\n**Task:** T2 — Show the wave\n\nRead the plan's Goal, Approach and Rules check, then the line of T2. Build only T2, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it.",
  )
})

test('an untitled step and task are named by their IDs alone', () => {
  const brief = briefFor(input({ unit: task('T1.2', '', 'T1'), parent: task('T1', '') }))

  expect(brief).toContain('\n**Task:** T1.2\n**Part of:** T1\n')
})

test("a step's brief names its task, reads both lines, and carries the notes", () => {
  const brief = briefFor(
    input({
      unit: task('T1.2', 'Parser', 'T1'),
      parent: task('T1', 'Parse'),
      notes: '`readTasks` is now `taskLines`.',
    }),
  )

  expect(brief).toEqual(
    "Build T1.2 of the plan /w/docs/plans/p/plan.md.\n\n**Worktree:** /w\n**Plan:** /w/docs/plans/p/plan.md\n**Task:** T1.2 — Parser\n**Part of:** T1 — Parse\n\nRead the plan's Goal, Approach and Rules check, then the lines of T1 and T1.2. Build only T1.2, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it.\n\n**From earlier units:** `readTasks` is now `taskLines`.",
  )
})
