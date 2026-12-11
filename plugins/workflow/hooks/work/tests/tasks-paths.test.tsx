import { expect, test } from 'claude-code/testing'

import { TREE } from './fixtures'
import { begin, DONE, PLAN, PLAN_PATH, RUN, ticked } from './tasks-kit'

test('a plan.md that is a link leading outside the worktree is neither read nor ticked', async ($, on) => {
  const target = '/home/u/secret/plan.md'
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [target]: PLAN }, links: { [PLAN_PATH]: target } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).text).toContain('is not a plan')
  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toContain('is not a plan')
  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toContain('is not a plan')
  expect(trace.files.get(target)).toBe(PLAN)
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
  expect(trace.spawns).toEqual([])
})

test('a plan reached through a linked worktree is used', async ($, on) => {
  const real = '/home/u/real-tree'
  const target = `${real}/docs/plans/p/plan.md`
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [target]: PLAN }, links: { [TREE]: real, [PLAN_PATH]: target } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(target)).toBe(ticked('T2'))
})

test('a plan.md that is a link to another plan of the same worktree is used, and ticks the target', async ($, on) => {
  const target = `${TREE}/docs/plans/other/plan.md`
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [target]: PLAN }, links: { [PLAN_PATH]: target } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(target)).toBe(ticked('T2'))
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
})

test('a plan whose real path cannot be resolved is refused for that, not for a link', async ($, on) => {
  const trace = await begin($, on, { unresolved: [PLAN_PATH] })
  const done = await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })
  const run = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(done.text).toBe(`${PLAN_PATH} could not be resolved.`)
  expect(run.text).toBe(`${PLAN_PATH} could not be resolved.`)
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
  expect(trace.spawns).toEqual([])
})

test('a worktree whose real path cannot be resolved is refused for that', async ($, on) => {
  await begin($, on, { unresolved: [TREE] })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).text).toBe(`${TREE} could not be resolved.`)
})

test('a file-system call that fails is reported as it failed, not as a link', async ($, on) => {
  const trace = await begin($, on, { existsFails: { [PLAN_PATH]: 'exists failed: EACCES' } })

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toMatch(/^run_tasks failed: .*exists failed: EACCES/)
  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).text).toMatch(/^task_done failed: .*exists failed: EACCES/)
  expect(trace.spawns).toEqual([])
})

test('a stat that fails is reported as it failed, not as a link', async ($, on) => {
  const trace = await begin($, on, { statFails: { [PLAN_PATH]: `stat ${PLAN_PATH} failed: EACCES` } })

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toMatch(/^run_tasks failed: .*failed: EACCES/)
  expect(trace.spawns).toEqual([])
})

test('a stat that finds the file gone is not a refusal', async ($, on) => {
  const trace = await begin($, on, { statFails: { [PLAN_PATH]: `stat ${PLAN_PATH} failed: ENOENT` } })

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).result).toContain(`Started from ${PLAN_PATH}:`)
  expect(trace.spawns).toHaveLength(2)
})

test('a plan path is made absolute and collapsed before it is used', async ($, on) => {
  const trace = await begin($, on)

  await $.tool.call({ tool: DONE, plan: 'docs/plans/x/../p/plan.md', task: 'T2' })

  expect(trace.files.get(PLAN_PATH)).toBe(ticked('T2'))
})

test('a path with .. segments, or outside every known worktree, is neither read nor ticked', async ($, on) => {
  const climbing = `${TREE}/docs/plans/../../notes.md`
  const outside = '/home/u/other/docs/plans/x/plan.md'
  const trace = await begin($, on, { files: { [climbing]: PLAN, [outside]: PLAN } })

  for (const plan of [climbing, outside]) {
    expect((await $.tool.call({ tool: DONE, plan, task: 'T2' })).text).toContain('is not a plan')
    expect((await $.tool.call({ tool: RUN, plan })).text).toContain('is not a plan')
  }

  expect(trace.files.get(climbing)).toBe(PLAN)
  expect(trace.files.get(outside)).toBe(PLAN)
  expect(trace.spawns).toEqual([])
})
