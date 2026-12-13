import { expect, test } from 'claude-code/testing'

import { itemsKey } from '../items/registry'
import { BOTTOM, changed, COMMIT, COPY, DRAFT, FOLDER, SLUG, UPPER } from './items-kit'
import { ROOT } from './fixtures'
import { DONE, DOCS, gate, withBottomWorktree, REGISTERED, registeredPlan, RUN, start, tick, UPPER_COPY, UPPER_FOLDER } from './registered-kit'


test('run_tasks without a plan runs the session plan, each unit in the worktree of its branch', async ($, on) => {
  const trace = await start($, on, registeredPlan())
  const reply = await $.tool.call({ tool: RUN })

  expect(trace.spawns.map(spawn => spawn.description)).toEqual(['Writer'])
  expect(trace.spawns[0]?.prompt).toContain(`**Branch:** ${BOTTOM}\n**Worktree:** ${FOLDER}\n**Plan:** ${COPY}`)
  expect(reply.result).toContain('Waiting on dependencies: T3 (after T1)')
})

test('a unit whose branch has no worktree yet is refused, naming work branch, and a unit of no branch is left to the lead', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1', 'T3') })
  const reply = await $.tool.call({ tool: RUN })

  expect(trace.spawns.map(spawn => spawn.description)).toEqual([])
  expect(reply.result).toContain(`Not started: T2: ${UPPER} has no worktree yet: make it with work, action branch`)
  expect(reply.result).toContain(`Not started: T5: ${DOCS} has no worktree yet: make it with work, action branch`)
  expect(reply.result).toContain('Not started: T4: no branch holds T4')
})

test('a dependency on the same branch needs only its tick, one on another branch needs its review passed', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const ticked = tick(REGISTERED, 'T1')
  const waiting = await start($, on, plan, {}, { bottom: ticked })
  const reply = await $.tool.call({ tool: RUN })

  expect(waiting.spawns.map(spawn => spawn.description)).toEqual(['Escape'])
  expect(reply.result).toContain(`T2 (after T1 until the review of ${BOTTOM} passed)`)
})

test('a unit of another branch starts once the review of the branch it depends on passed', async ($, on) => {
  const ticked = tick(REGISTERED, 'T1')
  const trace = await start($, on, registeredPlan(UPPER_FOLDER), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: ticked })

  await $.tool.call({ tool: RUN, tasks: ['T2'] })

  expect(trace.spawns.map(spawn => spawn.description)).toEqual(['Button'])
  expect(trace.spawns[0]?.prompt).toContain(`**Branch:** ${UPPER}\n**Worktree:** ${UPPER_FOLDER}\n**Plan:** ${UPPER_COPY}`)
})

test('a plan the person has not approved is refused', async ($, on) => {
  const trace = await start($, on, registeredPlan(), {})

  trace.store.set(itemsKey('/work/app'), { version: 1, items: [{ ...registeredPlan(), approved: null }] })

  expect((await $.tool.call({ tool: RUN })).text).toBe(`The plan ${SLUG} is not approved yet.`)
  expect((await $.tool.call({ tool: DONE, task: 'T1' })).text).toBe(`The plan ${SLUG} is not approved yet.`)
})

test('a registry stored by a newer version refuses the call and says why', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey('/work/app'), { version: 2, items: [] })

  expect((await $.tool.call({ tool: RUN })).text).toContain('the plugin does not read')
  expect((await $.tool.call({ tool: DONE, task: 'T1' })).text).toContain('does not read')
})

test('task_done ticks the copy in the worktree of the branch that owns the task, and commits the plan with its last tick', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  expect((await $.tool.call({ tool: DONE, task: 'T1' })).result).toBe('Ticked T1.')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1'))
  expect(trace.files.get(DRAFT)).toBe(REGISTERED)
  expect(changed(trace.calls)).toEqual([])

  expect((await $.tool.call({ tool: DONE, task: 'T3' })).result).toBe(`Ticked T3. Every task of ${BOTTOM} is ticked: the plan is committed on it.`)
  expect(changed(trace.calls)).toEqual([COMMIT])
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))
})

test('a commit that fails leaves the tick and says why', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { commands: { 'git commit': { exitCode: 1, stderr: 'hook refused' } } }, { bottom: tick(REGISTERED, 'T1') })
  const reply = await $.tool.call({ tool: DONE, task: 'T3' })

  expect(reply.result).toContain(`Ticked T3. Every task of ${BOTTOM} is ticked, but the plan could not be committed there, so the tick stays:`)
  expect(reply.result).toContain('hook refused')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))
})

test('a task of another stack, or of no branch, is ticked in the draft', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  await $.tool.call({ tool: DONE, task: 'T4' })
  await $.tool.call({ tool: DONE, task: 'T5' })

  expect(trace.files.get(DRAFT)).toBe(tick(REGISTERED, 'T4', 'T5'))
  expect(trace.files.get(COPY)).toBe(REGISTERED)
  expect(changed(trace.calls)).toEqual([])
})

test('a task of a branch with no worktree yet cannot be ticked, naming work branch', async ($, on) => {
  await start($, on, registeredPlan())

  expect((await $.tool.call({ tool: DONE, task: 'T2' })).text).toBe(`${UPPER} has no worktree yet: make it with work, action branch.`)
})

test('a plan or worktree the call names, which no item registered, works as before and commits nothing', async ($, on) => {
  const dirs = { [FOLDER]: [], [`${FOLDER}/docs/plans`]: [SLUG], [UPPER_FOLDER]: [] }
  const trace = await start($, on, { ...registeredPlan(), slug: 'other', draft: `${ROOT}/.tasks/drafts/other/plan.md` }, { dirs }, { bottom: tick(REGISTERED, 'T1') })

  expect((await $.tool.call({ tool: DONE, plan: COPY, task: 'T3' })).result).toBe('Ticked T3.')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))

  expect((await $.tool.call({ tool: DONE, worktree: FOLDER, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T2', 'T3'))
  expect(changed(trace.calls)).toEqual([])
})

test('a dependent starts once the task it depends on was merged, though the worktree of its branch is gone', async ($, on) => {
  const trace = await start($, on, withBottomWorktree(null), { merged: tick(REGISTERED, 'T1') })

  await $.tool.call({ tool: RUN, tasks: ['T2'] })

  expect(trace.spawns.map(spawn => spawn.description)).toEqual(['Button'])
})

test('a dependent still waits when the ref of a branch of the plan, the base of a later stack, holds the tick', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const stacked = { ...plan, stacks: [plan.stacks[0], { ...plan.stacks[1], base: BOTTOM }] } as typeof plan
  const commands = { [`git rev-parse --verify --quiet refs/remotes/origin/${BOTTOM}:docs/plans/${SLUG}/plan.md`]: { stdout: 'blob2\n' }, 'git cat-file blob blob2': { stdout: tick(REGISTERED, 'T1') } }
  const trace = await start($, on, stacked, { commands })

  await $.tool.call({ tool: RUN, tasks: ['T2'] })

  expect(trace.spawns).toEqual([])
})
