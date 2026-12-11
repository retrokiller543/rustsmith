import { expect, test } from 'claude-code/testing'

import { type Host, TREE } from './fixtures'
import { begin, descriptions, DONE, PLAN, PLAN_PATH, RUN, ticked, WAVES } from './tasks-kit'

const SECRET = '/home/u/secret/plan.md'
const PLANS = `${TREE}/docs/plans`
const OTHER = `${PLANS}/other/plan.md`
const NEWER = `${PLANS}/z/plan.md`
const ELSEWHERE = '/home/u/elsewhere'
const MOVED = `${PLAN_PATH} changed while it was read: it no longer leads to ${PLAN_PATH}.`
const NOT_OWN = `${PLANS} is not the worktree's own: a link leads it outside ${TREE}.`
/** A plan.md that is no link when it is checked, and a link to `SECRET` by the time it is read. */
const SWAPPED_IN: Partial<Host> = { files: { [PLAN_PATH]: PLAN, [SECRET]: PLAN }, moving: { [PLAN_PATH]: [PLAN_PATH, SECRET] } }

/** A plan.md that links to `OTHER` when it is checked, and to `SECRET`, holding `secret`, from then on. */
function relinked(secret: string): Partial<Host> {
  return { files: { [PLAN_PATH]: PLAN, [OTHER]: PLAN, [SECRET]: secret }, moving: { [PLAN_PATH]: [OTHER, SECRET] } }
}

test('a plan.md that is a link leading outside the worktree is neither read nor ticked', async ($, on) => {
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [SECRET]: PLAN }, links: { [PLAN_PATH]: SECRET } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).text).toContain('is not a plan')
  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toContain('is not a plan')
  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toContain('is not a plan')
  expect(trace.files.get(SECRET)).toBe(PLAN)
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
  expect(trace.spawns).toEqual([])
})

test('a plan reached through a linked worktree is used', async ($, on) => {
  const real = '/home/u/real-tree'
  const target = `${real}/docs/plans/p/plan.md`
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [target]: PLAN }, links: { [TREE]: real, [PLAN_PATH]: target } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(target)).toBe(ticked(PLAN, 'T2'))
})

test('a plan.md that is a link to another plan of the same worktree is used, and ticks the target', async ($, on) => {
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [OTHER]: PLAN }, links: { [PLAN_PATH]: OTHER } })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(OTHER)).toBe(ticked(PLAN, 'T2'))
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

test('a stat that finds the file gone is refused as missing', async ($, on) => {
  const trace = await begin($, on, { statFails: { [PLAN_PATH]: `stat ${PLAN_PATH} failed: ENOENT` } })

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toBe(`${PLAN_PATH} does not exist.`)
  expect(trace.spawns).toEqual([])
})

test('a stat that fails with ENOENT only inside its path is reported as it failed', async ($, on) => {
  const plan = `${TREE}/docs/plans/ENOENT/plan.md`
  const trace = await begin($, on, { files: { [plan]: PLAN }, statFails: { [plan]: `stat ${plan} failed: EACCES` } })

  expect((await $.tool.call({ tool: RUN, plan })).text).toMatch(/^run_tasks failed: .*failed: EACCES/)
  expect(trace.spawns).toEqual([])
})

test('a plan that is not there when checked is refused as missing', async ($, on) => {
  const trace = await begin($, on, { files: {} })

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toBe(`${PLAN_PATH} does not exist.`)
  expect(trace.spawns).toEqual([])
})

test('run_tasks reads the real path it checked, not through a link swapped in after the check', async ($, on) => {
  const trace = await begin($, on, relinked(WAVES))

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).result).toContain(`Started from ${PLAN_PATH}:`)
  expect(descriptions(trace)).toEqual(['Parse', 'Panel'])
})

test('task_done ticks the real path it checked, not through a link swapped in after the check', async ($, on) => {
  const trace = await begin($, on, relinked(PLAN))

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('Ticked T2.')
  expect(trace.files.get(OTHER)).toBe(ticked(PLAN, 'T2'))
  expect(trace.files.get(SECRET)).toBe(PLAN)
})

test('run_tasks refuses a plan that a link leads elsewhere by the time it was read, and starts nothing', async ($, on) => {
  const trace = await begin($, on, SWAPPED_IN)

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH })).text).toBe(MOVED)
  expect(trace.spawns).toEqual([])
})

test('task_done refuses a plan that a link leads elsewhere by the time it was read, and writes nothing', async ($, on) => {
  const trace = await begin($, on, SWAPPED_IN)

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).text).toBe(MOVED)
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
  expect(trace.files.get(SECRET)).toBe(PLAN)
})

test('looking for the branch plan passes over a candidate linked outside the worktree, and uses an older plan', async ($, on) => {
  const trace = await begin($, on, { plans: { p: PLAN, z: PLAN }, files: { [PLAN_PATH]: PLAN, [NEWER]: PLAN, [SECRET]: PLAN }, links: { [NEWER]: SECRET } })

  await $.tool.call({ tool: RUN, worktree: TREE })

  expect(descriptions(trace)).toEqual(['Parse', 'Panel'])
})

test('looking for the branch plan passes over a candidate whose check fails, and uses an older plan', async ($, on) => {
  const trace = await begin($, on, { plans: { p: PLAN, z: PLAN }, files: { [PLAN_PATH]: PLAN, [NEWER]: PLAN }, statFails: { [NEWER]: `stat ${NEWER} failed: EACCES` } })

  await $.tool.call({ tool: RUN, worktree: TREE })

  expect(descriptions(trace)).toEqual(['Parse', 'Panel'])
})

test('a docs/plans that is a link out of the worktree refuses the plan and starts nothing', async ($, on) => {
  const trace = await begin($, on, { dirs: { [PLANS]: [], [ELSEWHERE]: [] }, links: { [PLANS]: ELSEWHERE } })

  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toBe(NOT_OWN)
  expect(trace.spawns).toEqual([])
})

test('a docs/plans swapped for a link out of the worktree while the plans are looked up refuses the plan', async ($, on) => {
  const trace = await begin($, on, { dirs: { [PLANS]: [], [ELSEWHERE]: ['x'] }, files: { [PLAN_PATH]: PLAN, [`${ELSEWHERE}/x/plan.md`]: PLAN }, moving: { [PLANS]: [PLANS, ELSEWHERE] } })

  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toBe(NOT_OWN)
  expect(trace.spawns).toEqual([])
})

test('a docs/plans whose real path cannot be resolved refuses the plan', async ($, on) => {
  const trace = await begin($, on, { dirs: { [PLANS]: [] }, unresolved: [PLANS] })

  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toBe(`${PLANS} could not be resolved.`)
  expect(trace.spawns).toEqual([])
})

test('a candidate plan that a link leads elsewhere by the time it was read is refused in the lookup', async ($, on) => {
  const trace = await begin($, on, SWAPPED_IN)

  expect((await $.tool.call({ tool: RUN, worktree: TREE })).text).toBe(MOVED)
  expect(trace.spawns).toEqual([])
})

test('task_done reports a failed write, and does not write again once a folder of the plan path leads elsewhere', async ($, on) => {
  const planted = `${ELSEWHERE}/p/plan.md`
  const trace = await begin($, on, { files: { [PLAN_PATH]: PLAN, [planted]: '' }, flaky: PLAN_PATH, swapOnWrite: { of: PLAN_PATH, link: `${PLANS}/p`, to: `${ELSEWHERE}/p` } })
  const done = await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })

  expect(done.text).toStartWith('task_done failed: ')
  expect(done.text).toContain(`; ${PLAN_PATH} was not written again: its check refused`)
  expect(trace.files.get(planted)).toBe('')
  expect(trace.files.get(PLAN_PATH)).toBe(PLAN)
})

test('task_done reports a write cut short, and does not write again once the check of the plan path fails', async ($, on) => {
  const trace = await begin($, on, { torn: [PLAN_PATH], resolveFailsAfterTorn: { [PLAN_PATH]: `stat ${PLAN_PATH} failed: EACCES` } })
  const done = await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })

  expect(done.text).toStartWith('task_done failed: ')
  expect(done.text).toContain(`no implementation for fs.write; ${PLAN_PATH} was not written again: its check failed: `)
  expect(done.text).toContain(`stat ${PLAN_PATH} failed: EACCES.`)
  expect(trace.files.get(PLAN_PATH)).toBe(ticked(PLAN, 'T2'))
})

test('a plan path is made absolute and collapsed before it is used', async ($, on) => {
  const trace = await begin($, on)

  await $.tool.call({ tool: DONE, plan: 'docs/plans/x/../p/plan.md', task: 'T2' })

  expect(trace.files.get(PLAN_PATH)).toBe(ticked(PLAN, 'T2'))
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
