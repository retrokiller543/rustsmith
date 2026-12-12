import { expect, test } from 'claude-code/testing'

import { begin, descriptions, DONE, PLAN_PATH, RUN, STUCK, WAVES } from './tasks-kit'

test("a second run_tasks while the first call's units are unticked starts nothing and holds back their overlap", async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  const again = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(descriptions(trace)).toEqual(['One', 'Two'])
  expect(again.result).toBe(STUCK)
})

test('after task_done a unit no longer counts as running, so its overlap can start', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T1' })
  await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(descriptions(trace)).toEqual(['One', 'Two', 'Three'])
})

test('a unit whose spawn was refused is tried again by the next call', async ($, on) => {
  const trace = await begin($, on, { spawnDeny: 'depth cap' }, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(descriptions(trace)).toEqual(['One', 'Two', 'One', 'Two'])
})

test('run_tasks calls at once do not start the same unit or an overlap', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await Promise.all([
    $.tool.call({ tool: RUN, plan: PLAN_PATH }),
    $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T3'] }),
    $.tool.call({ tool: RUN, plan: PLAN_PATH }),
  ])

  expect(descriptions(trace)).toEqual(['One', 'Two'])
})

test('a line ticked by hand stops counting as started, so its overlap can start', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  trace.files.set(PLAN_PATH, WAVES.replace('- [ ] **T1 ', '- [x] **T1 '))
  await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(descriptions(trace)).toEqual(['One', 'Two', 'Three'])
})

test('tasks naming a unit that is on record as started starts it again, and the units it does not name stay skipped', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T1'] })

  expect(descriptions(trace)).toEqual(['One', 'Two', 'One'])
})

test('a unit named in tasks is no obstacle to its own restart, but still holds back an overlap it was not named with', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  const again = await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T1', 'T3'] })

  expect(descriptions(trace)).toEqual(['One', 'Two', 'One'])
  expect(again.result).toContain('Held back (files overlap a unit being built): T3')
})

test('tasks naming a task starts again the recorded steps of that task', async ($, on) => {
  const trace = await begin($, on)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T4'] })

  expect(descriptions(trace)).toEqual(['Parse', 'Panel', 'Panel'])
})

test('a spawn answered without an agent ID counts as started', async ($, on) => {
  const trace = await begin($, on, { isSpawnWithoutId: true }, WAVES)
  const first = await $.tool.call({ tool: RUN, plan: PLAN_PATH })
  const again = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(first.result).toContain('- T1 One: workflow:implementer, agent (no ID given)')
  expect(first.result).not.toContain('Not started')
  expect(descriptions(trace)).toEqual(['One', 'Two'])
  expect(again.result).toBe(STUCK)
})
