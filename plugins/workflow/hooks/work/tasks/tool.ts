import type { EngineInterface, On, ToolCallInput, ToolCallResult } from 'claude-code'

import { messageOf } from '../errors'
import { refreshAfter } from '../inbox/register'
import { text } from '../inbox/questions'
import { change } from '../inbox/store'
import { refreshLocal } from '../local'
import { findPlan, parsePlan, UNIT_ID, workUnits } from '../plan'
import { queue } from '../queue'
import type { PlanTask } from '../state'
import { board, checkoutAt } from '../state'
import { agentFor, branchOf, briefFor, descriptionFor } from './brief'
import { checkPlan } from './check'
import { filesOf, taskBlocks } from './files'
import { collapsePath, isPlanFile, isPlanIn } from './plan-path'
import { forgetUnit, noteAgent, noteStarted, openStarted } from './started'
import type { TickResult } from './tick'
import { tickTask } from './tick'
import type { Wave } from './waves'
import { pickWave, waitsFor } from './waves'

const RUN_TOOL = 'run_tasks'
const DONE_TOOL = 'task_done'
const RUN_NAME = 'mcp__workflow__run_tasks'
const DONE_NAME = 'mcp__workflow__task_done'
const BAD_TASKS = 'run_tasks: tasks must be a list of task IDs such as ["T2"]'
const NO_ID = '(no ID given)'
const NO_BACKGROUND = 'Background agents are off in this session; launch the implementers with the Agent tool.'
const NEXT_WAVE = "Their reports arrive as background agents' reports do. Verify each unit, tick it with task_done, then call run_tasks again for the next wave."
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

/** The plan a tool works on: its file and the worktree it lives in. */
type Target = { worktree: string; planPath: string }

/** A tool call refused, with the reason given to the model. */
type Denied = { deny: string }

/** Runs `run_tasks` calls one at a time, so two calls never pick their waves from the same state. */
const serially = queue()

/** A plugin tool's `result` is checked as an MCP tool's output: a string or content blocks, never an object. */
function reply(lines: readonly string[]) {
  return { result: lines.join('\n') }
}

/** What `fs.stat` answers for a path, links followed; null for a file that is gone, a failure otherwise. */
async function resolved($: EngineInterface, path: string): Promise<{ realPath?: string } | null> {
  return $.fs.stat(path, { resolve: true }).catch((error: unknown) => {
    if (messageOf(error).includes('ENOENT')) return null

    throw error
  })
}

/** Why the plan file cannot be used, every link followed: it or its worktree has no real path, or it does not lie at `<worktree>/docs/plans/<slug>/plan.md` of the worktree's own real path; null when it can, and for a file that is not there yet, which `task_done` says does not exist. File-system failures propagate. */
async function refusalFor($: EngineInterface, planPath: string, worktree: string): Promise<string | null> {
  if (!(await $.fs.exists(planPath))) return null

  const plan = await resolved($, planPath)
  const home = await resolved($, worktree)

  if (plan === null) return null

  if (plan.realPath === undefined) return `${planPath} could not be resolved.`

  if (home?.realPath === undefined) return `${worktree} could not be resolved.`

  return isPlanIn(plan.realPath, home.realPath) ? null : `${planPath} is not a plan: a link leads it outside ${worktree}.`
}

/** The target for a plan file in a worktree, unless a link leads the file out of that worktree or its path cannot be resolved. */
async function checked($: EngineInterface, worktree: string, planPath: string): Promise<Target | Denied> {
  const refusal = await refusalFor($, planPath, worktree)

  return refusal === null ? { worktree, planPath } : { deny: refusal }
}

/** The checkout at a path, once the session has read the worktrees if it did not know it; null when it is none. */
async function knownCheckout($: EngineInterface, path: string) {
  return checkoutAt(path) ?? (await refreshLocal($), checkoutAt(path))
}

/** Finds the plan from the path given, or from the worktree whose branch a plan names; why it cannot when it cannot. */
async function resolvePlan($: EngineInterface, input: Record<string, unknown>, tool: string): Promise<Target | Denied> {
  const named = text(input.plan)
  const root = text(input.worktree)

  if (named !== '') {
    const planPath = collapsePath(named.startsWith('/') ? named : `${await $.session.cwd()}/${named}`)
    const home = await knownCheckout($, planPath)

    return home !== null && isPlanIn(planPath, home.path) ? checked($, home.path, planPath) : { deny: `${planPath} is not a plan: it is not <worktree>/docs/plans/<slug>/plan.md in a worktree this session knows.` }
  }

  if (root === '') return { deny: `${tool} needs plan (the plan.md path) or worktree.` }

  const checkout = await knownCheckout($, root)

  if (checkout === null) return { deny: `${root} is not a known worktree.` }

  const plan = await findPlan($, checkout.path, checkout.branch)

  if (plan === null) return { deny: `No plan under ${checkout.path}/docs/plans/ names the branch ${checkout.branch ?? '(detached HEAD)'}.` }

  return checked($, checkout.path, `${checkout.path}/docs/plans/${plan.slug}/plan.md`)
}

/** The IDs `tasks` narrows the wave to, null when it is left out; a denial when it is anything but a non-empty list of non-empty strings. */
function idsOf(value: unknown): { only: string[] | null } | Denied {
  if (value === undefined) return { only: null }

  const ids = Array.isArray(value) ? value.map(text) : []

  return ids.length > 0 && ids.every(id => id !== '') ? { only: ids } : { deny: BAD_TASKS }
}

/** The IDs of the units of a worktree's plan whose agents are running now: the first word of a run's label. */
function runningIn(worktree: string): Set<string> {
  const home = checkoutAt(worktree)?.path ?? worktree
  const runs = [...board.runs.values()].filter(run => run.status === 'running' && run.checkout === home)

  return new Set(runs.map(run => run.label.split(' ')[0] ?? ''))
}

/** What starting one unit came to: its agent (null when the engine started one without naming it), or why it was refused. */
export type Spawned = { unit: PlanTask; agentId: string | null } | { unit: PlanTask; reason: string }

/** Starts one unit's agent, which the caller has put on record as started; the unit is off it again when the spawn is refused or throws. */
async function spawnUnit($: EngineInterface, unit: PlanTask, tasks: readonly PlanTask[], target: Target, text: string, notes: string | null): Promise<Spawned> {
  const prompt = briefFor({ planPath: target.planPath, worktree: target.worktree, branch: branchOf(text), unit, parent: tasks.find(task => task.id === unit.parent) ?? null, notes })

  const spawned = await $.agent.spawn({ prompt, description: descriptionFor(unit), subagentType: agentFor(unit.tier) }).catch((error: unknown) => ({ deny: messageOf(error), agentId: undefined }))

  if (spawned.deny !== undefined) {
    forgetUnit(target.worktree, unit.id)

    return { unit, reason: spawned.deny }
  }

  if (spawned.agentId !== undefined) noteAgent(target.worktree, unit.id, spawned.agentId)

  return { unit, agentId: spawned.agentId ?? null }
}

function unitLine(unit: PlanTask) {
  return unit.title === '' ? unit.id : `${unit.id} ${unit.title}`
}

/** The lines `run_tasks` answers with: the units started and their agents, the ones held back or waiting, and the ones the engine refused. */
export function waveLines(planPath: string, tasks: readonly PlanTask[], wave: Wave, spawns: readonly Spawned[], unknown: readonly string[] = []): string[] {
  const started = spawns.filter(spawned => 'agentId' in spawned)
  const refused = spawns.filter(spawned => 'reason' in spawned)

  return [
    started.length > 0 ? `Started from ${planPath}:` : `Nothing to start in ${planPath}.`,
    ...started.map(({ unit, agentId }) => `- ${unitLine(unit)}: ${agentFor(unit.tier)}, agent ${agentId ?? NO_ID}`),
    ...(wave.heldBack.length > 0 ? [`Held back (files overlap a unit being built): ${wave.heldBack.map(unit => unit.id).join(', ')}`] : []),
    ...(wave.waiting.length > 0 ? [`Waiting on dependencies: ${wave.waiting.map(unit => `${unit.id} (after ${waitsFor(unit, tasks).join(', ')})`).join(', ')}`] : []),
    ...(unknown.length > 0 ? [`Not in the plan: ${unknown.join(', ')}`] : []),
    ...refused.map(({ unit, reason }) => `Not started: ${unit.id}: ${reason}`),
    NEXT_WAVE,
  ]
}

/** Starts a background implementer for each ready unit of the plan and answers with their agent IDs. */
async function runTasks($: EngineInterface, input: Record<string, unknown>) {
  const target = await resolvePlan($, input, RUN_TOOL)

  if ('deny' in target) return target

  const narrowed = idsOf(input.tasks)

  if ('deny' in narrowed) return narrowed

  if (!(await $.agent.limits()).isBackgroundEnabled) return { deny: NO_BACKGROUND }

  const planText = await $.fs.read(target.planPath)
  const { tasks } = parsePlan('', planText)

  if (tasks.length === 0) return { deny: `${target.planPath} has no task lines.` }

  const recorded = openStarted(target.worktree, tasks)
  const files = new Map([...taskBlocks(planText)].map(([key, block]) => [key, filesOf(block)]))
  const only = narrowed.only ?? []
  const isRestarted = (id: string) => only.includes(id) || only.includes(tasks.find(task => task.id === id)?.parent ?? '')
  const running = new Set([...runningIn(target.worktree), ...recorded.filter(id => !isRestarted(id))])
  const wave = pickWave({ tasks, files, running, only: narrowed.only })
  const unknown = only.filter(id => !tasks.some(task => task.id === id))
  const pending = workUnits(tasks).filter(unit => !unit.done && UNIT_ID.test(unit.id))
  const spawns: Spawned[] = []

  if (pending.length === 0) return reply([`Every unit of ${target.planPath} is ticked. Verify the tasks whose steps are all ticked, then run the review.`])

  for (const unit of wave.start) {
    noteStarted(target.worktree, unit.id)
    spawns.push(await spawnUnit($, unit, tasks, target, planText, text(input.notes) || null))
  }

  return reply(waveLines(target.planPath, tasks, wave, spawns, unknown))
}

/** The sentence that follows a ticked step when it was the last open one of its task; empty otherwise. */
function lastStepNote(ticked: string, id: string): string {
  const tasks = parsePlan('', ticked).tasks
  const parent = tasks.find(task => task.id === id)?.parent ?? null
  const steps = tasks.filter(task => task.parent === parent)

  return parent !== null && steps.every(step => step.done) ? ` Every step of ${parent} is ticked: verify ${parent}'s done-when, then tick it with task_done.` : ''
}

/** Ticks one task or step in the plan file, leaving every other line as it was. */
async function taskDone($: EngineInterface, input: Record<string, unknown>) {
  const target = await resolvePlan($, input, DONE_TOOL)
  const id = text(input.task)
  const file = { isThere: true }
  let outcome = MISSING

  if ('deny' in target) return target

  if (id === '') return { deny: 'task_done needs task (the ID of the task or step, such as T2 or T1.2).' }

  await change($, target.planPath, current => {
    file.isThere = current !== null
    outcome = tickTask(current ?? '', id)

    return outcome.kind === 'ticked' ? outcome.text : null
  })

  if (!file.isThere) return { deny: `${target.planPath} does not exist.` }

  switch (outcome.kind) {
    case 'missing':
      return { deny: `No task ${id} in ${target.planPath}.` }
    case 'already':
      forgetUnit(target.worktree, id)

      return reply([`${id} was already ticked.`])
    case 'open-steps':
      return { deny: `${id} has unticked steps: ${outcome.steps.join(', ')}. Tick them first.` }
    case 'ticked':
      forgetUnit(target.worktree, id)

      return reply([`Ticked ${id}.${lastStepNote(outcome.text, id)}${await refreshAfter($)}`])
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
  on('tool.run', { tool: RUN_NAME }, ($, e) => serially(() => runTasks($, e as Record<string, unknown>))).catch(($, e, next) => ({
    deny: `run_tasks failed: ${next.error.message}. Launch the implementers with the Agent tool.`,
  }))

  on('tool.run', { tool: DONE_NAME }, ($, e) => taskDone($, e as Record<string, unknown>)).catch(($, e, next) => ({
    deny: `task_done failed: ${next.error.message}. The plan is unchanged unless it says otherwise; tick the line by hand.`,
  }))
}

function withNote(result: ToolCallResult, note: string): ToolCallResult {
  return result.deny === undefined ? { ...result, context: [...(result.context ?? []), note] } : result
}

/** After a Write or Edit of a plan.md under docs/plans/ that went through, tells the model what the plan lacks for the sidebar and `run_tasks`; the result is unchanged when it lacks nothing. */
export async function checkWrittenPlan($: EngineInterface, e: ToolCallInput, result: ToolCallResult): Promise<ToolCallResult> {
  const fields = e as Record<string, unknown>
  const path = fields.file_path

  if ((e.tool !== 'Write' && e.tool !== 'Edit') || result.deny !== undefined || result.isError === true) return result

  if (typeof path !== 'string' || !isPlanFile(path)) return result

  const stored = typeof fields.content === 'string' && e.tool === 'Write' ? fields.content : await $.fs.read(path).catch((error: unknown) => new Error(messageOf(error)))

  if (stored instanceof Error) return withNote(result, `The plan ${path} could not be checked: ${stored.message}.`)

  const missing = checkPlan(stored)

  return missing.length === 0 ? result : withNote(result, `The plan ${path} is missing: ${missing.join('; ')}. The /work sidebar and run_tasks read these.`)
}
