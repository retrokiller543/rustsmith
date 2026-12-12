import { expect, test } from 'claude-code/testing'

import { agentFor } from '../tasks/brief'
import { waveLines } from '../tasks/tool'
import { parsePlan } from '../plan'
import { TREE } from './fixtures'
import { spawnImplementer } from './session-kit'
import { begin, descriptions, DONE, PLAN, PLAN_PATH, RUN, STUCK, ticked, unitBrief, WAVE_NOTE, WAVES } from './tasks-kit'

const BAD_PLAN = '# P\n\n## Tasks\n\n- [ ] **T1 — A**\n'
const MISSING_NOTE = `The plan ${TREE}/docs/plans/q/plan.md is missing: a **Branch:** line naming the plan's branch; a done when on T1. The /work sidebar and run_tasks read these.`

function startedSpawns() {
  return [
    { subagentType: agentFor('junior'), description: 'Parse', prompt: unitBrief('T2') },
    { subagentType: agentFor('standard'), description: 'Panel', prompt: unitBrief('T4.1', 'T4') },
  ]
}

test('run_tasks starts one background agent per ready unit and holds back an overlap', async ($, on) => {
  const trace = await begin($, on)
  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(trace.spawns).toEqual(startedSpawns())
  expect(reply.result).toContain('Held back (files overlap a unit being built): T3')
})

test('the reply names each started unit with its agent, and the waits and refusals', () => {
  const tasks = parsePlan('p', PLAN).tasks
  const [, t2, t3, , t41] = tasks
  const wave = { start: [t3, t41], heldBack: [t3], waiting: [t2] }

  expect(waveLines(PLAN_PATH, tasks, wave, [{ unit: t3, agentId: 'a1' }, { unit: t41, agentId: 'a2' }])).toEqual([
    `Started from ${PLAN_PATH}:`,
    '- T3 Wide: workflow:senior-implementer, agent a1',
    '- T4.1 Panel: workflow:implementer, agent a2',
    'Held back (files overlap a unit being built): T3',
    'Waiting on dependencies: T2 (after T1)',
    WAVE_NOTE,
  ])
  expect(waveLines(PLAN_PATH, tasks, { start: [t2], heldBack: [], waiting: [] }, [{ unit: t2, reason: 'depth cap' }])).toEqual([`Nothing to start in ${PLAN_PATH}.`, 'Not started: T2: depth cap', WAVE_NOTE])
})

test('units whose agents run are not started again, and their files hold an overlap back', async ($, on) => {
  const trace = await begin($, on)

  await spawnImplementer($, unitBrief('T2'), 'Parse')
  await spawnImplementer($, unitBrief('T4.1', 'T4'), 'Panel')

  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(trace.spawns).toHaveLength(2)
  expect(reply.result).toBe(STUCK)
})

test('the worktree names the plan when no path is given', async ($, on) => {
  const trace = await begin($, on)

  await $.tool.call({ tool: RUN, worktree: TREE })

  expect(trace.spawns).toEqual(startedSpawns())
})

test('tasks narrows the wave, and notes reach every brief', async ($, on) => {
  const trace = await begin($, on)

  await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T4'], notes: 'T1 renamed `x`.' })

  expect(descriptions(trace)).toEqual(['Panel'])
  expect(trace.spawns[0]?.prompt).toBe(`${unitBrief('T4.1', 'T4')}\n\n**From earlier units:** T1 renamed \`x\`.`)
})

test('without a plan or a worktree it says what is needed', async ($, on) => {
  await begin($, on)

  expect((await $.tool.call({ tool: RUN })).text).toBe('run_tasks needs plan (the plan.md path) or worktree.')
})

test('a spawn the engine refuses is listed as not started', async ($, on) => {
  await begin($, on, { spawnDeny: 'depth cap' })

  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(reply.result).toBe([`Nothing to start in ${PLAN_PATH}.`, 'Held back (files overlap a unit being built): T3', 'Not started: T2: depth cap', 'Not started: T4.1: depth cap', WAVE_NOTE].join('\n'))
})

test('with background agents off it denies and starts nothing', async ($, on) => {
  const trace = await begin($, on, { isBackgroundOff: true })
  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(reply.text).toBe('Background agents are off in this session; launch the implementers with the Agent tool.')
  expect(trace.spawns).toEqual([])
})

test('a plan with every unit ticked says so', async ($, on) => {
  await begin($, on, {}, ticked(PLAN, 'T2', 'T3', 'T4.1'))

  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(reply.result).toBe(`Every unit of ${PLAN_PATH} is ticked. Verify the tasks whose steps are all ticked, then run the review.`)
})

test('task_done ticks only its own line', async ($, on) => {
  const trace = await begin($, on)
  const reply = await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })

  expect(reply.result).toBe('Ticked T2.')
  expect(trace.files.get(PLAN_PATH)).toBe(ticked(PLAN, 'T2'))
})

test('task_done refuses a task with unticked steps, and says when its last step is ticked', async ($, on) => {
  const trace = await begin($, on)

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T4' })).text).toBe('T4 has unticked steps: T4.1. Tick them first.')

  const step = await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T4.1' })

  expect(step.result).toBe("Ticked T4.1. Every step of T4 is ticked: verify T4's done-when, then tick it with task_done.")
  expect(trace.files.get(PLAN_PATH)).toBe(ticked(PLAN, 'T4.1'))
})

test('task_done refuses a task the plan lacks and notes one already ticked', async ($, on) => {
  await begin($, on)

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T9' })).text).toBe(`No task T9 in ${PLAN_PATH}.`)

  await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })

  expect((await $.tool.call({ tool: DONE, plan: PLAN_PATH, task: 'T2' })).result).toBe('T2 was already ticked.')
})

test('writing a plan without its Branch line or done-whens adds a note for the model', async ($, on) => {
  await begin($, on)

  const written = await $.tool.call({ tool: 'Write', file_path: `${TREE}/docs/plans/q/plan.md`, content: BAD_PLAN })

  expect(written.context).toEqual([MISSING_NOTE])
})

test('a draft is told what it lacks while it can still change, however its path is spelled', async ($, on) => {
  const path = `${TREE}/.tasks/drafts/q/plan.md`

  await begin($, on)

  for (const spelled of [path, `${path} `, `${TREE}/x/../.tasks/drafts/q/plan.md`]) {
    const written = await $.tool.call({ tool: 'Write', file_path: spelled, content: BAD_PLAN })

    expect(written.context).toEqual([MISSING_NOTE.replace('docs/plans', '.tasks/drafts')])
  }
})

test('a complete plan, or a file that is no plan, gets no note', async ($, on) => {
  await begin($, on)

  const complete = await $.tool.call({ tool: 'Write', file_path: `${TREE}/docs/plans/q/plan.md`, content: PLAN })
  const other = await $.tool.call({ tool: 'Write', file_path: `${TREE}/docs/notes.md`, content: BAD_PLAN })
  const nested = await $.tool.call({ tool: 'Write', file_path: `${TREE}/docs/plans/q/sub/plan.md`, content: BAD_PLAN })

  expect(complete.context).toBeUndefined()
  expect(other.context).toBeUndefined()
  expect(nested.context).toBeUndefined()
})

test('an edit is checked against the file as stored', async ($, on) => {
  const trace = await begin($, on)

  trace.files.set(`${TREE}/docs/plans/q/plan.md`, BAD_PLAN)

  const edited = await $.tool.call({ tool: 'Edit', file_path: `${TREE}/docs/plans/q/plan.md`, old_string: 'a', new_string: 'b' })

  expect(edited.context).toEqual([MISSING_NOTE])
})

test('an ID the plan does not have is named, and the others still start', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)
  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: ['T2', 'T9'] })

  expect(descriptions(trace)).toEqual(['Two'])
  expect(reply.result).toContain('Not in the plan: T9')
})

test('a plan with no task lines is refused', async ($, on) => {
  const trace = await begin($, on, {}, '# P\n\n**Branch:** x\n')
  const reply = await $.tool.call({ tool: RUN, plan: PLAN_PATH })

  expect(reply.text).toBe(`${PLAN_PATH} has no task lines.`)
  expect(trace.spawns).toEqual([])
})

test('tasks that is no list of IDs is refused, not taken for every unit', async ($, on) => {
  const trace = await begin($, on, {}, WAVES)
  const message = 'run_tasks: tasks must be a list of task IDs such as ["T2"]'

  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: 'T2' })).text).toBe(message)
  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: [] })).text).toBe(message)
  expect((await $.tool.call({ tool: RUN, plan: PLAN_PATH, tasks: [''] })).text).toBe(message)
  expect(trace.spawns).toEqual([])
})

test('task_done on a plan file that does not exist says so', async ($, on) => {
  const missing = `${TREE}/docs/plans/zz/plan.md`

  await begin($, on)

  expect((await $.tool.call({ tool: DONE, plan: missing, task: 'T2' })).text).toBe(`${missing} does not exist.`)
})
