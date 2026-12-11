import { waitingInReview } from '../inbox/collect'
import type { Checkout, PlanTask, Run } from '../state'
import { board } from '../state'
import { type Elements, type Tone, RUN_TONE, runsIn } from './shared'

/** Where a task stands: ticked, being built, ready to start, waiting on another task, or waiting on the person. */
type TaskState = 'done' | 'running' | 'ready' | 'waiting' | 'you'

const REVIEW_TASK = 'Review'

const LOOK: Record<TaskState, { mark: string; tone: Tone | undefined }> = {
  done: { mark: '✓', tone: 'success' },
  running: { mark: '●', tone: 'warning' },
  ready: { mark: '○', tone: undefined },
  waiting: { mark: '·', tone: undefined },
  you: { mark: '◆', tone: 'warning' },
}

function runFor(task: PlanTask, runs: readonly Run[]): Run | null {
  const matching = runs.filter(run => run.label === task.id || run.label.startsWith(`${task.id} `))

  return matching.find(run => run.status === 'running') ?? matching[matching.length - 1] ?? null
}

/** What a task waits for: its own `depends on`, and for a step its task's too. */
function waitsFor(task: PlanTask, tasks: readonly PlanTask[]): string[] {
  const parent = tasks.find(other => other.id === task.parent)

  return [...(parent?.dependsOn ?? []), ...task.dependsOn]
}

function stateOf(task: PlanTask, tasks: readonly PlanTask[], steps: readonly PlanTask[], run: Run | null, runs: readonly Run[], onYou: number): TaskState {
  const isWaiting = waitsFor(task, tasks).some(id => tasks.find(other => other.id === id)?.done === false)
  const isBuilding = run?.status === 'running' || steps.some(step => !step.done && runFor(step, runs)?.status === 'running')

  if (task.done) return 'done'

  if (task.id === REVIEW_TASK && onYou > 0) return 'you'

  if (isBuilding) return 'running'

  return isWaiting ? 'waiting' : 'ready'
}

function taskRow({ Box, Text }: Elements, task: PlanTask, tasks: readonly PlanTask[], runs: readonly Run[], onYou: number) {
  const steps = tasks.filter(step => step.parent === task.id)
  const run = steps.length > 0 ? null : runFor(task, runs)
  const state = stateOf(task, tasks, steps, run, runs, onYou)
  const look = LOOK[state]
  const indent = task.parent === null ? '  ' : '    '
  const details = [
    task.tier === 'standard' || steps.length > 0 ? null : task.tier,
    steps.length > 0 ? `${steps.filter(step => step.done).length}/${steps.length} steps` : null,
    state === 'waiting' ? `after ${waitsFor(task, tasks).join(', ')}` : null,
    state === 'you' ? `waiting on you (${onYou})` : null,
  ].filter(part => part !== null)

  return (
    <Box key={`task-${task.id}`} flexDirection="column">
      <Box>
        <Text color={look.tone}>{`${indent}${look.mark} `}</Text>
        <Text bold={state === 'running'} dimColor={state === 'done' || state === 'waiting'}>
          {task.title === '' ? task.id : `${task.id} ${task.title}`}
        </Text>
        {details.length > 0 && <Text dimColor>{` · ${details.join(' · ')}`}</Text>}
      </Box>
      {run !== null && state !== 'done' && (
        <Text color={RUN_TONE[run.status]}>{`${indent}    ${run.tier} · ${run.status === 'running' ? (run.lastTool ?? 'starting') : run.status}`}</Text>
      )}
    </Box>
  )
}

function planBlock(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements
  const plan = checkout.plan

  if (plan === null) return null

  return (
    <Box key={`plan-${checkout.path}`} flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold={checkout.isCurrent}>{checkout.branch ?? '(detached HEAD)'}</Text>
        <Text dimColor>{`  ${plan.slug} · ${plan.done}/${plan.total}`}</Text>
      </Box>
      {plan.tasks.map(task => taskRow(elements, task, plan.tasks, runsIn(checkout.path), waitingInReview(checkout)))}
    </Box>
  )
}

/** The Tasks tab: each worktree's plan, task by task, with the implementer building each. */
export function drawTasks(elements: Elements) {
  const { Box, Text } = elements
  const planned = board.checkouts.filter(checkout => checkout.plan !== null)

  return (
    <Box flexDirection="column">
      {planned.length === 0 && <Text dimColor>No worktree has a plan. Write one with workflow:plan.</Text>}
      {planned.map(checkout => planBlock(elements, checkout))}
    </Box>
  )
}
