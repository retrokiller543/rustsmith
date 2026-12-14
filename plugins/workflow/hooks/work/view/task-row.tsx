import type { TaskStatus } from '../items/status'
import type { PlanTask, Run } from '../state'
import { cellsOf, fitted } from './cells'
import { shownLine } from './plan-text'
import { type Elements, type Tone, RUN_TONE, age } from './shared'

/** The mark of a status, its word, and the colour of both; a status that has no colour is drawn plain. */
type Look = { mark: string; word: string; tone: Tone | undefined }

/** How each status is drawn. The six marks differ without colour, so the colour only adds to them. */
export const LOOK: Record<TaskStatus, Look> = {
  'not-started': { mark: '○', word: 'not started', tone: undefined },
  working: { mark: '●', word: 'working', tone: 'warning' },
  'work-complete': { mark: '◑', word: 'built', tone: undefined },
  reviewing: { mark: '◎', word: 'reviewing', tone: undefined },
  fixing: { mark: '↻', word: 'fixing', tone: 'error' },
  complete: { mark: '✓', word: 'complete', tone: 'success' },
}

/** The statuses in the order a task goes through them, which is the order of the legend. */
export const STATUSES: readonly TaskStatus[] = ['not-started', 'working', 'work-complete', 'reviewing', 'fixing', 'complete']

const BAR = '━'
const RULE = '─'
const MAX_BAR = 24
const MIN_BAR = 4
const MIN_TITLE = 8

/** One task or step to draw: its status, what it waits on, the agent that last ran on it, the open gate rows in its files (named only while it is fixing), and where its key and indent come from. */
export type Row = { task: PlanTask; status: TaskStatus; waits: string[]; run: Run | null; fixes: string[]; key: string; indent: string; isDim: boolean }

/** The agent of a unit: the one running now, else the last one that ran under its ID. */
export function runFor(task: PlanTask, runs: readonly Run[]): Run | null {
  const matching = runs.filter(run => run.label === task.id || run.label.startsWith(`${task.id} `))

  return matching.find(run => run.status === 'running') ?? matching[matching.length - 1] ?? null
}

/** The mark before a row's title, the title, the word at the right, and a line under the row. The word goes when the title would be left with fewer than a few cells, since the mark still says the status; what a task waits on goes on a line of its own then, as it names what to wait for. */
export function rowTexts({ task, status, waits, indent }: Row, columns: number): { lead: string; title: string; word: string; below: string } {
  const lead = `${indent}${LOOK[status].mark} `
  const isWaiting = status === 'not-started' && waits.length > 0
  const word = isWaiting ? `after ${shownLine(waits.join(', '))}` : LOOK[status].word
  const title = shownLine(task.title === '' ? task.id : `${task.id} ${task.title}`)
  const room = Math.max(1, columns - cellsOf(lead))
  const isRoomy = room - cellsOf(word) - 1 >= MIN_TITLE

  return {
    lead,
    title: fitted(title, isRoomy ? room - cellsOf(word) - 1 : room),
    word: isRoomy ? word : '',
    below: !isRoomy && isWaiting ? fitted(`${indent}  ${word}`, columns) : '',
  }
}

/** One task or step: mark, title and, at the right, its status word or what it waits on; under it the agent's line, and for a task that is fixing the open gate rows in its files. */
export function drawRow({ Box, Text }: Elements, row: Row, columns: number) {
  const { task, status, run, fixes, indent, isDim } = row
  const { lead, title, word, below } = rowTexts(row, columns)
  const { tone } = LOOK[status]
  const isWaiting = status === 'not-started' && row.waits.length > 0
  const isRunLine = run !== null && (run.status === 'running' || !task.done)
  const where = `${indent}  `

  return (
    <Box key={row.key} flexDirection="column">
      <Box justifyContent="space-between">
        <Box>
          <Text color={isDim ? undefined : tone} dimColor={isDim}>{lead}</Text>
          <Text bold={!isDim && (status === 'working' || status === 'fixing')} dimColor={isDim || status === 'complete' || isWaiting}>{title}</Text>
        </Box>
        {word !== '' && <Text color={isDim ? undefined : tone} dimColor={isDim || tone === undefined}>{word}</Text>}
      </Box>
      {below !== '' && <Text dimColor>{below}</Text>}
      {isRunLine && (
        <Text color={isDim ? undefined : RUN_TONE[run.status]} dimColor={isDim}>
          {fitted(`${where}⚙ ${run.tier} · ${run.status === 'running' ? shownLine(run.lastTool ?? 'starting') : run.status} · ${age(run.startedAt)}`, columns)}
        </Text>
      )}
      {fixes.length > 0 && <Text dimColor>{fitted(`${where}gate: ${fixes.map(shownLine).join(', ')}`, columns)}</Text>}
    </Box>
  )
}

/** The six marks with their words, in rows that wrap when the pane is narrow. */
export function drawLegend({ Box, Text }: Elements) {
  return (
    <Box key="legend" flexWrap="wrap" columnGap={2}>
      {STATUSES.map(status => (
        <Text key={`legend-${status}`} color={LOOK[status].tone} dimColor={LOOK[status].tone === undefined}>{`${LOOK[status].mark} ${LOOK[status].word}`}</Text>
      ))}
    </Box>
  )
}

/** A bar `width` cells wide with the share of `done` in `total` filled: a cell stays unfilled while anything is open, one is filled once anything is done, and none is filled when there is nothing to do. */
export function progressLine({ Box, Text }: Elements, done: number, total: number, width: number, isDim = false) {
  const cells = Math.max(1, Math.floor(width))
  const share = Math.round((cells * done) / Math.max(1, total))
  const filled = total <= 0 || done <= 0 ? 0 : done >= total ? cells : Math.min(cells - 1, Math.max(1, share))

  return (
    <Box>
      {filled > 0 && <Text color={isDim ? undefined : 'success'} dimColor={isDim}>{BAR.repeat(filled)}</Text>}
      {filled < cells && <Text dimColor>{RULE.repeat(cells - filled)}</Text>}
    </Box>
  )
}

/** The bar and the count of what is done, under `key`. `long` is the count in words, `short` what stands when `long` leaves no room for the bar; a pane too narrow for the bar drops it and the count loses its space. */
export function countBar(elements: Elements, key: string, { done, total }: { done: number; total: number }, columns: number, words: { long: string; short?: string }, isDim: boolean) {
  const { Box, Text } = elements
  const label = barWidth(columns, words.long) > 0 ? words.long : (words.short ?? words.long)
  const width = barWidth(columns, label)

  return (
    <Box key={key}>
      {width > 0 && progressLine(elements, done, total, width, isDim)}
      <Text dimColor>{width > 0 ? label : label.trim()}</Text>
    </Box>
  )
}

/** The width of a progress bar beside `label`: at most 24 cells, and 0 when fewer than 4 are left. */
export function barWidth(columns: number, label: string): number {
  const room = Math.min(MAX_BAR, columns - cellsOf(label))

  return room < MIN_BAR ? 0 : room
}
