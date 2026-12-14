import { STAGES, stageName } from '../items/stages'
import { innerColumns } from './inbox-card'
import { BUTTON_CHROME, type CardTone, card, chip } from './card'
import { cellsOf, fit, LONG_CELLS } from './cells'
import { type Elements, plural } from './shared'
import { countBar } from './task-row'
import { labelRow, runLine } from './work-lines'
import type { BranchLine, TreeGroup, TreeSection } from './work-branches'
import type { ItemCard } from './work-plan'

/** What an item's controls do: unfold a run of its branches or fold it by its key in the state of what is unfolded, and ask the lead to clean it up or to take it over. */
export type ItemActions = { toggle: (key: string) => void; cleanUp: (name: string) => void; takeOver: (name: string) => void }

/** What an item is drawn from: the keys that are unfolded, and the columns of the pane. */
export type ItemView = { unfolded: ReadonlySet<string>; columns: number }

const MIDDLE = '├─ '
const LAST = '└─ '
const BRANCH_SIDE = '│  '
const BLANK_SIDE = '   '
const CLEAN_UP = 'Clean up'
const TAKE_OVER = 'Take over'

/** The colour of an item's chip and card: a stage that rests on facts that were not all read is never green. */
function toneOf({ stage, isSure }: Pick<ItemCard, 'stage' | 'isSure'>): CardTone {
  switch (stage) {
    case 'plan':
      return 'planMode'
    case 'merged':
      return 'success'
    case 'green':
    case 'review':
      return isSure ? 'success' : 'warning'
    case 'build':
    case 'ship':
      return 'warning'
  }
}

/** The issue of an item and its name, on one line that fits in what the chip leaves. */
function head(elements: Elements, item: ItemCard, room: number) {
  const { Box, Text } = elements
  const issue = item.issue === null ? '' : `${fit(item.issue, 12)} `
  const name = fit(item.name, room - cellsOf(issue))

  return (
    <Box key={`head-${item.key}`}>
      {issue !== '' && (
        <Text color={item.isMine ? 'claude' : undefined} dimColor={!item.isMine} bold>
          {issue}
        </Text>
      )}
      <Text bold dimColor={!item.isMine}>{name}</Text>
    </Box>
  )
}

/** What an item's stage is called: a stage that rests on facts nobody read says so. */
function labelOf({ stage, isSure }: Pick<ItemCard, 'stage' | 'isSure'>): string {
  return `${stage.toUpperCase()}${isSure ? '' : ' ?'}`
}

/** The first line of an item: its name and, at the right, its stage. */
function headLine(elements: Elements, item: ItemCard, view: ItemView) {
  const { Box, Text } = elements
  const label = labelOf(item)
  const room = Math.max(1, view.columns - cellsOf(label) - 3)

  return (
    <Box key={`line-${item.key}`} justifyContent="space-between">
      {head(elements, item, room)}
      {item.isMine ? chip(elements, label, toneOf(item)) : <Text dimColor>{label}</Text>}
    </Box>
  )
}

/** The button an item offers: Clean up for merged work of this session whose worktrees remain, Take over for unmerged work whose session is gone, both only for an item in the repository the work tool acts on. */
function buttonOf({ cleanUp, takeOver, key, isInThisRepo }: ItemCard, actions: ItemActions): { key: string; label: string; press: () => void } | null {
  if (!isInThisRepo) return null

  if (cleanUp !== null) return { key: `clean-${key}`, label: CLEAN_UP, press: () => actions.cleanUp(cleanUp.name) }

  return takeOver === null ? null : { key: `take-over-${key}`, label: TAKE_OVER, press: () => actions.takeOver(takeOver) }
}

/** The sentence under the name, and the item's button beside it; under it when the line has no room. */
function statusLine(elements: Elements, item: ItemCard, columns: number, actions: ItemActions) {
  const { Box, Text, Button } = elements
  const offered = buttonOf(item, actions)
  const button = offered === null ? 0 : cellsOf(offered.label) + BUTTON_CHROME
  const isBeside = offered !== null && columns - button - 1 >= 12
  const control = offered === null ? null : <Button key={offered.key} label={offered.label} onPress={offered.press} />

  return (
    <Box key={`status-${item.key}`} flexDirection="column">
      <Box justifyContent="space-between">
        <Text dimColor>{fit(item.status, isBeside ? columns - button - 1 : columns)}</Text>
        {isBeside && control}
      </Box>
      {!isBeside && control}
    </Box>
  )
}

/** The stages in order with a mark each: done before the stage the item is at, filled at it, empty after it. Wraps in a narrow pane. */
function stageMarks({ Box, Text }: Elements, item: ItemCard) {
  const at = STAGES.indexOf(item.stage)
  const isMerged = item.stage === 'merged'

  return (
    <Box key={`marks-${item.key}`} flexWrap="wrap" columnGap={1}>
      {STAGES.map((stage, index) => {
        const isHere = index === at
        const mark = index < at || (isHere && isMerged) ? '✓' : isHere ? '●' : '○'
        const unsure = isHere && !item.isSure ? ' ?' : ''

        return (
          <Text key={`mark-${item.key}-${stage}`} bold={isHere} color={index < at || (isHere && isMerged && item.isMine) ? 'success' : undefined} dimColor={index > at}>
            {`${mark}${stageName(stage)}${unsure}`}
          </Text>
        )
      })}
    </Box>
  )
}

/** The bar and the count of tasks ticked; a narrow pane drops the bar. */
function progressRow(elements: Elements, item: ItemCard, columns: number) {
  if (item.progress === null) return null

  const { done, total } = item.progress

  return countBar(elements, `progress-${item.key}`, item.progress, columns, { long: ` ${done}/${total} ${total === 1 ? 'task' : 'tasks'}` }, !item.isMine)
}

/** One branch of the tree: its connector, its pull request and name and, at the right or under it, what is known of it. */
function branchRow(elements: Elements, branch: BranchLine, lead: string, columns: number, isDim: boolean) {
  const label = branch.pull === null ? branch.name : `#${branch.pull} ${branch.name}`

  return labelRow(elements, { key: `branch-${branch.key}`, lead, label, parts: branch.parts, isBold: branch.isHere, isDim }, columns)
}

/** A run of neighbours that fold to one line: a button that unfolds it, and once unfolded folds it again, with each of its branches under it. */
function runRows(elements: Elements, group: Extract<TreeGroup, { kind: 'run' }>, lead: string, isLast: boolean, view: ItemView, actions: ItemActions, isDim: boolean) {
  const { Box, Button } = elements
  const isUnfolded = view.unfolded.has(group.fold)
  const side = isLast ? BLANK_SIDE : BRANCH_SIDE

  return (
    <Box key={`run-${group.key}`} flexDirection="column">
      <Button key={`fold-${group.key}`} plain label={`${isUnfolded ? 'Fold' : 'Unfold'} ${group.label}`} onPress={() => actions.toggle(group.fold)}>
        {labelRow(elements, { key: `run-line-${group.key}`, lead: `${lead}${isUnfolded ? '▾ ' : '▸ '}`, label: group.label, parts: group.parts, isBold: false, isDim }, view.columns)}
      </Button>
      {isUnfolded && group.branches.map((branch, at) => branchRow(elements, branch, `${side}${at === group.branches.length - 1 ? LAST : MIDDLE}`, view.columns, isDim))}
    </Box>
  )
}

/** The groups of a stack as a tree. */
function sectionRows(elements: Elements, section: TreeSection, view: ItemView, actions: ItemActions, isDim: boolean) {
  const { Box, Text } = elements

  return (
    <Box key={`section-${section.key}`} flexDirection="column">
      {section.heading !== null && <Text dimColor>{fit(section.heading, view.columns)}</Text>}
      {section.groups.map((group, at) => {
        const isLast = at === section.groups.length - 1
        const lead = isLast ? LAST : MIDDLE

        return group.kind === 'one' ? branchRow(elements, group.branch, lead, view.columns, isDim) : runRows(elements, group, lead, isLast, view, actions, isDim)
      })}
    </Box>
  )
}

/** What an item holds below its status when it is open: the stages, the progress, the tree of branches, the agents and the notes about its plan. */
function body(elements: Elements, item: ItemCard, view: ItemView, actions: ItemActions) {
  const { Box, Text } = elements
  const { columns } = view
  const isDim = !item.isMine

  return (
    <Box key={`body-${item.key}`} flexDirection="column">
      {stageMarks(elements, item)}
      {progressRow(elements, item, columns)}
      {item.sections.map(section => sectionRows(elements, section, view, actions, isDim))}
      {item.branchesLeftOut > 0 && <Text dimColor>{`${item.branchesLeftOut} more ${item.branchesLeftOut === 1 ? 'branch' : 'branches'} not shown`}</Text>}
      {item.runs.map(run => runLine(elements, `run-${item.key}-${run.agentId}`, run, columns, isDim))}
      {item.runsLeftOut > 0 && <Text dimColor>{`${plural(item.runsLeftOut, 'more agent')} not shown`}</Text>}
      {item.notes.map((note, at) => (
        <Text key={`note-${item.key}-${at}`} dimColor>{fit(note, LONG_CELLS)}</Text>
      ))}
      {item.notesLeftOut > 0 && <Text dimColor>{`${plural(item.notesLeftOut, 'more note')} not shown`}</Text>}
    </Box>
  )
}

/** The attached item: its name and stage, its status, its stages, progress, branches, agents and notes. This session's item is a card in the colour of its stage; another session's is plain and dim. */
export function drawItem(elements: Elements, item: ItemCard, view: ItemView, actions: ItemActions) {
  const { Box } = elements
  const inner = item.isMine ? innerColumns(view.columns) : view.columns
  const shown = { ...view, columns: inner }

  const children = (
    <Box flexDirection="column">
      {headLine(elements, item, shown)}
      {statusLine(elements, item, inner, actions)}
      {body(elements, item, shown, actions)}
    </Box>
  )

  return item.isMine ? card(elements, { id: item.key, tone: toneOf(item), isFocused: false }, children) : <Box key={`plain-${item.key}`} flexDirection="column" marginBottom={1}>{children}</Box>
}
