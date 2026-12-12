import { REVIEW_TASK } from '../items/checks'
import type { TaskStatus } from '../items/status'
import type { PlanTask, Run } from '../state'
import { type Elements, type Tone, RUN_TONE } from './shared'

const LOOK: Record<TaskStatus, { mark: string; word: string; tone: Tone | undefined }> = {
  'not-started': { mark: '○', word: 'not started', tone: undefined },
  working: { mark: '●', word: 'working', tone: 'warning' },
  'work-complete': { mark: '◐', word: 'work complete', tone: undefined },
  reviewing: { mark: '◎', word: 'reviewing', tone: undefined },
  fixing: { mark: '●', word: 'fixing', tone: 'warning' },
  complete: { mark: '✓', word: 'complete', tone: 'success' },
}

/** One task or step to draw: its status, what it waits on, the agent that last ran on it, and where its key and indent come from. */
export type Row = { task: PlanTask; status: TaskStatus; waits: string[]; steps: PlanTask[]; run: Run | null; key: string; indent: string; isDim: boolean }

/** What the Review line shows: whether it is ticked, how many branches passed their gate of how many, and how many findings wait on the person. */
export type ReviewLine = { isTicked: boolean; passed: number; total: number; onYou: number; key: string; indent: string; isDim: boolean }

/** The agent of a unit: the one running now, else the last one that ran under its ID. */
export function runFor(task: PlanTask, runs: readonly Run[]): Run | null {
  const matching = runs.filter(run => run.label === task.id || run.label.startsWith(`${task.id} `))

  return matching.find(run => run.status === 'running') ?? matching[matching.length - 1] ?? null
}

/** One task or step: mark, title, status and details, and under it the agent's line. */
export function drawRow({ Box, Text }: Elements, row: Row) {
  const { task, status, waits, steps, run, indent, isDim } = row
  const look = LOOK[status]
  const isWaiting = status === 'not-started' && waits.length > 0
  const details = [
    look.word,
    task.tier === 'standard' || steps.length > 0 ? null : task.tier,
    steps.length > 0 ? `${steps.filter(step => step.done).length}/${steps.length} steps` : null,
    isWaiting ? `after ${waits.join(', ')}` : null,
  ].filter(part => part !== null)
  const isRunLine = run !== null && (run.status === 'running' || !task.done)

  return (
    <Box key={row.key} flexDirection="column">
      <Box>
        <Text color={isDim ? undefined : look.tone} dimColor={isDim}>{`${indent}${look.mark} `}</Text>
        <Text bold={status === 'working'} dimColor={isDim || status === 'complete' || isWaiting}>
          {task.title === '' ? task.id : `${task.id} ${task.title}`}
        </Text>
        <Text dimColor>{` · ${details.join(' · ')}`}</Text>
      </Box>
      {isRunLine && (
        <Text color={isDim ? undefined : RUN_TONE[run.status]} dimColor={isDim}>
          {`${indent}    ${run.tier} · ${run.status === 'running' ? (run.lastTool ?? 'starting') : run.status}`}
        </Text>
      )}
    </Box>
  )
}

/** The Review line: how many branches passed their gate, and the findings that wait on the person, which mark it ◆. */
export function drawReview({ Box, Text }: Elements, line: ReviewLine) {
  const { isTicked, passed, total, onYou, indent, isDim } = line
  const mark = onYou > 0 ? '◆' : isTicked ? '✓' : '○'
  const tone: Tone | undefined = onYou > 0 ? 'warning' : isTicked ? 'success' : undefined
  const details = [`${passed}/${total} ${total === 1 ? 'branch' : 'branches'} passed`, onYou > 0 ? `waiting on you (${onYou})` : null].filter(part => part !== null)

  return (
    <Box key={line.key}>
      <Text color={isDim ? undefined : tone} dimColor={isDim}>{`${indent}${mark} `}</Text>
      <Text dimColor={isDim || isTicked}>{REVIEW_TASK}</Text>
      <Text dimColor>{` · ${details.join(' · ')}`}</Text>
    </Box>
  )
}
