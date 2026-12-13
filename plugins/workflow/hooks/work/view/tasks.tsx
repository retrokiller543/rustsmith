import { sectionRule } from './card'
import { cellsOf, fitted } from './cells'
import { shownLine } from './plan-text'
import { type Elements, OTHER_SESSIONS } from './shared'
import { LOOK, barWidth, drawLegend, drawRow, progressLine } from './task-row'
import { type BranchBlock, type PlanBlock, type ReviewLine, type TasksPlan, type WaveLine, LIMITS } from './tasks-plan'

/** What the tab is drawn from: the plans, the keys of the finished branches that are unfolded, and the columns of the pane. */
export type TasksView = { plan: TasksPlan; unfolded: ReadonlySet<string>; columns: number }

/** What the tab's controls do: fold a finished branch, or unfold it. */
export type TasksActions = { toggle: (key: string) => void }

/** The prefix of the keys of branches in the state of what is unfolded, which the Needs you cards share. */
export const FOLD_PREFIX = 'tasks-fold:'

const EMPTY = 'No worktree has a plan. Write one with workflow:plan-first.'
const NO_TASKS = 'This plan has no tasks.'
const FOOTER = 'Status is read from ticks, agents and the gate.'
const NO_BRANCHES = 'no branches yet'
const NOTE_CELLS = 500

/** The key a branch is kept under in the state of what is unfolded. */
export function foldKey(branch: Pick<BranchBlock, 'key'>): string {
  return `${FOLD_PREFIX}${branch.key}`
}

/** A text as one drawn line of at most `columns` cells. */
function fit(text: string, columns: number): string {
  return fitted(shownLine(text), Math.max(1, columns))
}

/** The plan's issue, name and detail, on one line that fits. */
function planHead({ Box, Text }: Elements, block: PlanBlock, columns: number) {
  const issue = block.issue === null ? '' : `${fit(block.issue, 12)} `
  const name = fit(block.name, columns - cellsOf(issue))
  const detail = block.detail === '' ? '' : ` · ${fit(block.detail, columns)}`
  const hasDetail = detail !== '' && cellsOf(issue) + cellsOf(name) + cellsOf(detail) <= columns

  return (
    <Box key={`head-${block.key}`}>
      {issue !== '' && (
        <Text color={block.isDim ? undefined : 'claude'} dimColor={block.isDim} bold>
          {issue}
        </Text>
      )}
      <Text bold dimColor={block.isDim}>{name}</Text>
      {hasDetail && <Text dimColor>{detail}</Text>}
    </Box>
  )
}

/** The bar and the count of tasks complete. A narrow pane drops the word, and then the bar. */
function planCount(elements: Elements, block: PlanBlock, columns: number) {
  const { Box, Text } = elements

  if (block.progress === null) return null

  const { done, total } = block.progress
  const long = ` ${done}/${total} complete`
  const label = barWidth(columns, long) > 0 ? long : ` ${done}/${total}`
  const width = barWidth(columns, label)

  return (
    <Box key={`count-${block.key}`}>
      {width > 0 && progressLine(elements, done, total, width, block.isDim)}
      <Text dimColor>{width > 0 ? label : label.trim()}</Text>
    </Box>
  )
}

/** The branch line: an arrow, its name and, at the right, how many of its rows are complete. A branch whose rows are all complete is a button that folds and unfolds it. */
function branchHead(elements: Elements, branch: BranchBlock, state: { isOpen: boolean; isDim: boolean }, columns: number, actions: TasksActions) {
  const { isOpen, isDim } = state
  const { Box, Text, Button } = elements
  const count = branch.isFoldable ? `✓ ${branch.done}/${branch.total}` : `${branch.done}/${branch.total}`
  const hasCount = columns - cellsOf(count) - 1 >= 10
  const title = fit(branch.title ?? '', columns - 2 - (hasCount ? cellsOf(count) + 1 : 0))
  const line = (
    <Box justifyContent="space-between">
      <Box>
        <Text dimColor>{isOpen ? '▾ ' : '▸ '}</Text>
        <Text bold dimColor={isDim}>{title}</Text>
      </Box>
      {hasCount && <Text color={branch.isFoldable && !isDim ? 'success' : undefined} dimColor={!branch.isFoldable || isDim}>{count}</Text>}
    </Box>
  )

  if (!branch.isFoldable) return <Box key={`branch-${branch.key}`}>{line}</Box>

  return (
    <Button key={`fold-${branch.key}`} plain label={`${isOpen ? 'Fold' : 'Unfold'} ${title}`} onPress={() => actions.toggle(foldKey(branch))}>
      {line}
    </Button>
  )
}

/** A branch: its line, and its rows unless it is finished and folded. */
function branchLines(elements: Elements, branch: BranchBlock, isDim: boolean, view: TasksView, actions: TasksActions) {
  const { Box } = elements
  const isOpen = !branch.isFoldable || view.unfolded.has(foldKey(branch))

  return (
    <Box key={`block-${branch.key}`} flexDirection="column">
      {branch.title !== null && branchHead(elements, branch, { isOpen, isDim }, view.columns, actions)}
      {isOpen && branch.rows.map(row => drawRow(elements, row, view.columns))}
    </Box>
  )
}

/** One wave: its number, the mark that stands for it, its task IDs and how many are complete. */
function waveLine({ Box, Text }: Elements, wave: WaveLine, columns: number, isDim: boolean) {
  const { mark, tone } = LOOK[wave.status]
  const word = wave.done === wave.total ? 'all complete' : `${wave.done}/${wave.total} complete`
  const lead = `${wave.number} ${mark} `
  const ids = `${wave.ids.join(' ')}${wave.more > 0 ? ` +${wave.more}` : ''}`
  const hasWord = columns - cellsOf(lead) - cellsOf(word) - 3 >= 8
  const shown = fit(ids, columns - cellsOf(lead) - (hasWord ? cellsOf(word) + 3 : 0))

  return (
    <Box key={wave.key}>
      <Text dimColor>{`${wave.number} `}</Text>
      <Text color={isDim ? undefined : tone} dimColor={isDim}>{`${mark} `}</Text>
      <Text bold={!isDim && (wave.status === 'working' || wave.status === 'fixing')} dimColor={isDim || wave.status === 'complete' || wave.status === 'not-started'}>{shown}</Text>
      {hasWord && <Text dimColor>{`   ${word}`}</Text>}
    </Box>
  )
}

/** The Review line: the branches that passed their gate, and at the right the findings that wait on the person. */
function reviewLine({ Box, Text }: Elements, line: ReviewLine, columns: number, isDim: boolean) {
  const { isTicked, passed, total, onYou } = line
  const mark = isTicked ? '✓' : passed > 0 ? '◎' : '○'
  const text = total === 0 ? NO_BRANCHES : `${passed} of ${total} ${total === 1 ? 'branch' : 'branches'} passed`
  const waiting = onYou > 0 ? `◆ ${onYou} on you` : ''
  const hasWaiting = waiting !== '' && columns - cellsOf(waiting) - 3 >= 10

  return (
    <Box justifyContent="space-between">
      <Box>
        <Text color={isTicked && !isDim ? 'success' : undefined} dimColor={!isTicked || isDim}>{`${mark} `}</Text>
        <Text dimColor={isDim}>{fit(text, columns - 2 - (hasWaiting ? cellsOf(waiting) + 1 : 0))}</Text>
      </Box>
      {hasWaiting && <Text color={isDim ? undefined : 'warning'} dimColor={isDim}>{waiting}</Text>}
    </Box>
  )
}

/** One plan: its head and count, the notes, its stacks with their branches, the waves and the Review line. */
function planBlock(elements: Elements, block: PlanBlock, view: TasksView, actions: TasksActions) {
  const { Box, Text } = elements
  const { columns } = view

  return (
    <Box key={block.key} flexDirection="column" marginBottom={1}>
      {planHead(elements, block, columns)}
      {planCount(elements, block, columns)}
      {block.notes.map((note, at) => (
        <Text key={`note-${block.key}-${at}`} dimColor>{fit(note, NOTE_CELLS)}</Text>
      ))}
      {block.progress?.total === 0 && <Text dimColor>{NO_TASKS}</Text>}
      {block.sections.map(section => (
        <Box key={`section-${section.key}`} flexDirection="column">
          {section.heading !== null && <Text dimColor>{fit(section.heading, columns)}</Text>}
          {section.branches.map(branch => branchLines(elements, branch, block.isDim, view, actions))}
        </Box>
      ))}
      {block.leftOut > 0 && <Text dimColor>{`${block.leftOut} more ${block.leftOut === 1 ? 'task' : 'tasks'} not shown, ${LIMITS.rows} are drawn in all`}</Text>}
      {block.waves.length > 0 && sectionRule(elements, 'WAVES', columns)}
      {block.waves.map(wave => waveLine(elements, wave, columns, block.isDim))}
      {block.wavesLeftOut > 0 && <Text dimColor>{`${block.wavesLeftOut} more waves not shown`}</Text>}
      {block.review !== null && sectionRule(elements, 'REVIEW', columns)}
      {block.review !== null && reviewLine(elements, block.review, columns, block.isDim)}
    </Box>
  )
}

/** The Tasks tab: the six marks, then the plans this session registered, the plans of worktrees that are not registered, and the plans of other sessions, each with its branches, its waves and its Review line. A branch whose tasks are all complete is one line until it is unfolded. Drawn from `view` alone, at the width it gives. */
export function drawTasks(elements: Elements, view: TasksView, actions: TasksActions) {
  const { Box, Text } = elements
  const { own, loose, others, leftOut } = view.plan

  if (own.length + loose.length + others.length === 0) return <Text dimColor>{EMPTY}</Text>

  return (
    <Box flexDirection="column">
      {drawLegend(elements)}
      <Text> </Text>
      {own.map(block => planBlock(elements, block, view, actions))}
      {loose.map(block => planBlock(elements, block, view, actions))}
      {others.length > 0 && <Text bold dimColor>{OTHER_SESSIONS}</Text>}
      {others.map(block => planBlock(elements, block, view, actions))}
      {leftOut > 0 && <Text dimColor>{`${leftOut} more ${leftOut === 1 ? 'plan' : 'plans'} not shown`}</Text>}
      <Text dimColor>{fit(FOOTER, view.columns)}</Text>
    </Box>
  )
}
