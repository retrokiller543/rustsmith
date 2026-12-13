import type { EngineInterface, On, ToolCallInput, ToolCallResult } from 'claude-code'

import { messageOf } from '../errors'
import { refreshAfter } from '../inbox/register'
import { text } from '../inbox/questions'
import { change } from '../inbox/store'
import { parsePlan, workUnits } from '../plan'
import { queue } from '../queue'
import { runningIn } from '../runs'
import type { PlanTask } from '../state'
import { agentFor, briefFor, descriptionFor } from './brief'
import { checkPlan } from './check'
import { checkoutOf, writtenPath } from './plan-path'
import { calledPlan, commitLastTick, registeredSource, tickingFor } from './registered'
import type { Place, Source } from './source'
import { sourceOf } from './source'
import { forgetUnit, noteAgent, noteStarted, openStarted } from './started'
import type { Denied } from './target'
import { missing, movedSince, readChecked } from './target'
import type { TickResult } from './tick'
import { tickTask } from './tick'
import type { Wave, Waits } from './waves'
import { isNamed, isOpenUnit, pickWave, waitsFor } from './waves'

const RUN_TOOL = 'run_tasks'
const DONE_TOOL = 'task_done'
const RUN_NAME = 'mcp__workflow__run_tasks'
const DONE_NAME = 'mcp__workflow__task_done'
const BAD_TASKS = 'run_tasks: tasks must be a list of task IDs such as ["T2"]'
const NO_ID = '(no ID given)'
const NO_BACKGROUND = 'Background agents are off in this session; launch the implementers with the Agent tool.'
const NEXT_WAVE = "Their reports arrive as background agents' reports do. Verify each unit, tick it with task_done, then call run_tasks again for the next wave."
const LEAD_ONLY = 'run_tasks and task_done belong to the lead; a subagent works in the worktree it was given.'
const MISSING: TickResult = { kind: 'missing' }

/** What the `run_tasks` tool takes. */
export const RUN_TASKS_SCHEMA = {
  type: 'object',
  properties: {
    plan: { type: 'string', description: "The path of the plan's plan.md, absolute or relative to the session's directory" },
    worktree: { type: 'string', description: 'The absolute path of the worktree whose plan to run; used when plan is left out' },
    tasks: { type: 'array', items: { type: 'string' }, description: 'Start only these units, or the steps of these tasks (such as T2 or T3.1); left out, every ready unit starts' },
    notes: { type: 'string', description: 'What earlier units changed that the new ones need to know; added to every brief' },
  },
} as const

/** What the `task_done` tool takes. */
export const TASK_DONE_SCHEMA = {
  type: 'object',
  properties: {
    task: { type: 'string', description: 'The ID of the task or step to tick, such as T2 or T1.2, or Review' },
    plan: { type: 'string', description: "The path of the plan's plan.md, absolute or relative to the session's directory" },
    worktree: { type: 'string', description: 'The absolute path of the worktree whose plan to tick in; used when plan is left out' },
  },
  required: ['task'],
} as const

/** Runs `run_tasks` calls one at a time, so two calls never pick their waves from the same state. */
const serially = queue()

/** A plugin tool's `result` is checked as an MCP tool's output: a string or content blocks, never an object. */
function reply(lines: readonly string[]) {
  return { result: lines.join('\n') }
}

/** The IDs `tasks` narrows the wave to, null when it is left out; a denial when it is anything but a non-empty list of non-empty strings. */
function idsOf(value: unknown): { only: string[] | null } | Denied {
  if (value === undefined) return { only: null }

  const ids = Array.isArray(value) ? value.map(text) : []

  return ids.length > 0 && ids.every(id => id !== '') ? { only: ids } : { deny: BAD_TASKS }
}

/** What starting one unit came to: its agent (null when the engine started one without naming it), or why it was refused. */
export type Spawned = { unit: PlanTask; agentId: string | null } | { unit: PlanTask; reason: string }

/** Starts one unit's agent, which the caller has put on record as started; the unit is off it again when the spawn is refused or throws. */
async function spawnUnit($: EngineInterface, unit: PlanTask, tasks: readonly PlanTask[], place: Place, notes: string | null): Promise<Spawned> {
  const prompt = briefFor({ planPath: place.planPath, worktree: place.worktree, branch: place.branch, unit, parent: tasks.find(task => task.id === unit.parent) ?? null, notes })

  const spawned = await $.agent.spawn({ prompt, description: descriptionFor(unit), subagentType: agentFor(unit.tier) }).catch((error: unknown) => ({ deny: messageOf(error), agentId: undefined }))

  if (spawned.deny !== undefined) {
    forgetUnit(place.worktree, unit.id)

    return { unit, reason: spawned.deny }
  }

  if (spawned.agentId !== undefined) noteAgent(place.worktree, unit.id, spawned.agentId)

  return { unit, agentId: spawned.agentId ?? null }
}

function unitLine(unit: PlanTask) {
  return unit.title === '' ? unit.id : `${unit.id} ${unit.title}`
}

/** The lines `run_tasks` answers with: the units started and their agents, the ones held back or waiting, and the ones the engine refused. */
export function waveLines(planPath: string, tasks: readonly PlanTask[], wave: Wave, spawns: readonly Spawned[], unknown: readonly string[] = [], waits?: Waits): string[] {
  const started = spawns.filter(spawned => 'agentId' in spawned)
  const refused = spawns.filter(spawned => 'reason' in spawned)

  return [
    started.length > 0 ? `Started from ${planPath}:` : `Nothing to start in ${planPath}.`,
    ...started.map(({ unit, agentId }) => `- ${unitLine(unit)}: ${agentFor(unit.tier)}, agent ${agentId ?? NO_ID}`),
    ...(wave.heldBack.length > 0 ? [`Held back (files overlap a unit being built): ${wave.heldBack.map(unit => unit.id).join(', ')}`] : []),
    ...(wave.waiting.length > 0 ? [`Waiting on dependencies: ${wave.waiting.map(unit => `${unit.id} (after ${(waits?.get(unit.id) ?? waitsFor(unit, tasks)).join(', ')})`).join(', ')}`] : []),
    ...(unknown.length > 0 ? [`Not in the plan: ${unknown.join(', ')}`] : []),
    ...refused.map(({ unit, reason }) => `Not started: ${unit.id}: ${reason}`),
    NEXT_WAVE,
  ]
}

/** The plan a call runs: this session's plan as registered, or the plan file the call names when no item has its slug; a refusal when there is none. */
async function sourceFor($: EngineInterface, input: Record<string, unknown>): Promise<Source | Denied> {
  const called = await calledPlan($, input, RUN_TOOL)

  if ('deny' in called) return called

  if (called.kind === 'registered') return registeredSource($, called.registered)

  const planText = await readChecked($, called.target)

  return typeof planText === 'string' ? sourceOf(called.target, planText) : planText
}

/** Starts a background implementer for each ready unit of the plan and answers with their agent IDs. Only the lead does, as only it verifies a unit. */
async function runTasks($: EngineInterface, input: Record<string, unknown>, agentId: string | undefined) {
  if (agentId !== undefined) return { deny: LEAD_ONLY }

  const narrowed = idsOf(input.tasks)

  if ('deny' in narrowed) return narrowed

  if (!(await $.agent.limits()).isBackgroundEnabled) return { deny: NO_BACKGROUND }

  const source = await sourceFor($, input)

  if ('deny' in source) return source

  const { tasks, files, worktrees, waits, name } = source

  if (tasks.length === 0) return { deny: `${name} has no task lines.` }

  const recorded = worktrees.flatMap(worktree => openStarted(worktree, tasks))
  const only = narrowed.only ?? []
  const isRestarted = (id: string) => isNamed({ id, parent: tasks.find(task => task.id === id)?.parent ?? null }, only)
  const running = new Set([...worktrees.flatMap(worktree => [...runningIn(worktree)]), ...recorded.filter(id => !isRestarted(id))])
  const pending = workUnits(tasks).filter(isOpenUnit)
  const unplaced = pending.filter(unit => typeof source.placeOf(unit) === 'string' && (waits?.get(unit.id)?.length ?? 0) === 0)
  const wave = pickWave({ tasks, files, running, only: narrowed.only, waits, skip: new Set(unplaced.map(unit => unit.id)) })
  const unknown = only.filter(id => !tasks.some(task => task.id === id))
  const unready = unplaced.filter(unit => !running.has(unit.id) && (narrowed.only === null || isNamed(unit, narrowed.only)))
  const spawns: Spawned[] = unready.map(unit => ({ unit, reason: String(source.placeOf(unit)) }))

  if (pending.length === 0) return reply([`Every unit of ${name} is ticked. Verify the tasks whose steps are all ticked, then run the review.`])

  for (const unit of wave.start) {
    const place = source.placeOf(unit)

    if (typeof place === 'string') continue

    noteStarted(place.worktree, unit.id)
    spawns.push(await spawnUnit($, unit, tasks, place, text(input.notes) || null))
  }

  return reply(waveLines(name, tasks, wave, spawns, unknown, waits))
}

/** The sentence that follows a ticked step when it was the last open one of its task; empty otherwise. */
function lastStepNote(ticked: string, id: string): string {
  const tasks = parsePlan('', ticked).tasks
  const parent = tasks.find(task => task.id === id)?.parent ?? null
  const steps = tasks.filter(task => task.parent === parent)

  return parent !== null && steps.every(step => step.done) ? ` Every step of ${parent} is ticked: verify ${parent}'s done-when, then tick it with task_done.` : ''
}

/** Ticks one task or step in the plan file, leaving every other line as it was, and commits the plan when that was the last tick of its branch. Only the lead does, as the tick says it verified the unit. */
async function taskDone($: EngineInterface, input: Record<string, unknown>, agentId: string | undefined) {
  if (agentId !== undefined) return { deny: LEAD_ONLY }

  const id = text(input.task)
  const ticking = await tickingFor($, input, id, DONE_TOOL)
  const file: { isThere: boolean; moved: Denied | null } = { isThere: true, moved: null }
  let outcome = MISSING

  if ('deny' in ticking) return ticking

  const { target } = ticking

  if (id === '') return { deny: 'task_done needs task (the ID of the task or step, such as T2 or T1.2).' }

  const isStillThere = async () => {
    file.moved = await movedSince($, target)

    return file.moved === null
  }

  await change(
    $,
    target.realPath,
    async current => {
      file.isThere = current !== null
      outcome = (await isStillThere()) ? tickTask(current ?? '', id) : MISSING

      return outcome.kind === 'ticked' ? outcome.text : null
    },
    isStillThere,
  )

  if (file.moved !== null) return file.moved

  if (!file.isThere) return missing(target.planPath)

  switch (outcome.kind) {
    case 'missing':
      return { deny: `No task ${id} in ${target.planPath}.` }
    case 'already':
      forgetUnit(target.worktree, id)

      return reply([`${id} was already ticked.${await commitLastTick($, ticking)}`])
    case 'open-steps':
      return { deny: `${id} has unticked steps: ${outcome.steps.join(', ')}. Tick them first.` }
    case 'ticked':
      forgetUnit(target.worktree, id)

      return reply([`Ticked ${id}.${lastStepNote(outcome.text, id)}${await commitLastTick($, ticking)}${await refreshAfter($)}`])
  }
}

export async function registerTaskTools($: EngineInterface) {
  await $.tool.register({
    name: RUN_TOOL,
    description:
      "Start the implementers of a plan's ready tasks and steps in the background, one agent per unit, and return at once with their agent IDs. It picks the units whose dependencies are ticked and whose files do not overlap a unit being built, with the agent each unit's tier names. Verify each unit when its report arrives, tick it with task_done, then call it again for the next wave.",
    inputSchema: RUN_TASKS_SCHEMA,
  })
  await $.tool.register({
    name: DONE_TOOL,
    description: "Tick one task or step in the plan's plan.md after you verified its done-when. A task whose steps are not all ticked is refused. Only that line changes.",
    inputSchema: TASK_DONE_SCHEMA,
  })
}

export function registerTaskHooks(on: On) {
  on('tool.run', { tool: RUN_NAME }, ($, e) => serially(() => runTasks($, e as Record<string, unknown>, e.agentId))).catch(($, e, next) => ({
    deny: `run_tasks failed: ${next.error.message}. Launch the implementers with the Agent tool.`,
  }))

  on('tool.run', { tool: DONE_NAME }, ($, e) => serially(() => taskDone($, e as Record<string, unknown>, e.agentId))).catch(($, e, next) => ({
    deny: `task_done failed: ${next.error.message}. The plan is unchanged unless it says otherwise; tick the line by hand.`,
  }))
}

function withNote(result: ToolCallResult, note: string): ToolCallResult {
  return result.deny === undefined ? { ...result, context: [...(result.context ?? []), note] } : result
}

/** After a Write or Edit of a plan, or of a draft while it can still change, that went through, tells the model what the plan lacks for the sidebar and `run_tasks`; the result is unchanged when it lacks nothing. */
export async function checkWrittenPlan($: EngineInterface, e: ToolCallInput, result: ToolCallResult): Promise<ToolCallResult> {
  const fields = e as Record<string, unknown>
  if ((e.tool !== 'Write' && e.tool !== 'Edit') || result.deny !== undefined || result.isError === true) return result

  const path = typeof fields.file_path === 'string' ? await writtenPath($, fields.file_path) : ''

  if (checkoutOf(path) === null) return result

  const stored = typeof fields.content === 'string' && e.tool === 'Write' ? fields.content : await $.fs.read(path).catch((error: unknown) => new Error(messageOf(error)))

  if (stored instanceof Error) return withNote(result, `The plan ${path} could not be checked: ${stored.message}.`)

  const missing = checkPlan(stored)

  return missing.length === 0 ? result : withNote(result, `The plan ${path} is missing: ${missing.join('; ')}. The /work sidebar and run_tasks read these.`)
}
