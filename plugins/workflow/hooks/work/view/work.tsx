import type { WaitingCount } from '../pane-titles'
import { sectionRule } from './card'
import { cellsOf } from './cells'
import { type Elements, OTHER_SESSIONS, plural } from './shared'
import { type ItemActions, drawItem } from './work-item'
import { fit, labelRow, LONG_CELLS, runLine } from './work-lines'
import type { CheckoutLine, ForgeLine, PullLine, WatchLines, WorkPlan } from './work-plan'

/** What the tab is drawn from: what it holds, the keys that are unfolded, how many things wait in Needs you as the titles last counted, and the columns of the pane. */
export type WorkView = { plan: WorkPlan; unfolded: ReadonlySet<string>; waiting: WaitingCount; columns: number }

/** What the tab's controls do: those of an item, and going to Needs you. */
export type WorkActions = ItemActions & { openNeedsYou: () => void }

const NEEDS_YOU = 'need you ›'

/** The way into Needs you: how many things wait there, which is the whole tab's count, since the board cannot tell which item each belongs to. A count that is not known yet or could not be read is drawn as unknown; nothing is drawn when nothing waits. */
function needsYou({ Box, Text, Button }: Elements, waiting: WaitingCount, actions: WorkActions) {
  if (waiting === 0) return null

  const count = typeof waiting === 'number' ? String(waiting) : '?'

  return (
    <Box key="needs-you">
      <Button key="open-needs-you" plain label={`Open Needs you, ${count} wait`} onPress={() => actions.openNeedsYou()}>
        <Text color={typeof waiting === 'number' ? 'warning' : undefined} bold>{`◆ ${count} `}</Text>
        <Text bold>{NEEDS_YOU}</Text>
      </Button>
    </Box>
  )
}

/** A checkout no item holds: its branch, and what is known of it. */
function checkoutRow(elements: Elements, line: CheckoutLine, columns: number) {
  const { Box, Text } = elements
  const label = line.repo === null ? line.name : `${line.name} · ${line.repo}`

  return (
    <Box key={line.key} flexDirection="column">
      {labelRow(elements, { key: `${line.key}-row`, lead: '', label, parts: line.parts, isBold: line.isHere, isDim: false }, columns)}
      {line.runs.map(run => runLine(elements, `${line.key}-run-${run.agentId}`, run, columns, false))}
      {line.runsLeftOut > 0 && <Text dimColor>{`${plural(line.runsLeftOut, 'more agent')} not shown`}</Text>}
    </Box>
  )
}

/** The checkouts no item holds, or where the search for a repository looked when it found none. */
function checkoutSection(elements: Elements, plan: WorkPlan, columns: number) {
  const { Box, Text } = elements
  const { checkouts, checkoutsLeftOut, searched } = plan

  if (searched !== null) return <Text key="searched" dimColor>{`No git repository in ${searched} or the folders right below it.`}</Text>

  if (checkouts.length === 0) return null

  return (
    <Box key="checkouts" flexDirection="column" marginTop={1}>
      {sectionRule(elements, `OTHER CHECKOUTS · ${checkouts.length + checkoutsLeftOut}`, columns)}
      {checkouts.map(line => checkoutRow(elements, line, columns))}
      {checkoutsLeftOut > 0 && <Text dimColor>{`${checkoutsLeftOut} more not shown`}</Text>}
    </Box>
  )
}

/** The agents no worktree could be found for. */
function runSection(elements: Elements, plan: WorkPlan, columns: number) {
  const { Box, Text } = elements

  if (plan.runs.length === 0) return null

  return (
    <Box key="unplaced" flexDirection="column" marginTop={1}>
      <Text bold>Other implementers</Text>
      {plan.runs.map(run => runLine(elements, `unplaced-${run.agentId}`, run, columns, false))}
      {plan.runsLeftOut > 0 && <Text dimColor>{`${plural(plan.runsLeftOut, 'more agent')} not shown`}</Text>}
    </Box>
  )
}

/** A pull request the watch follows: its number and branch, the parts of its state, and the problem it could not be read with. */
function pullRow({ Box, Text }: Elements, pull: PullLine, columns: number) {
  const head = `Watching #${pull.number}`
  const branch = fit(pull.branch, columns - cellsOf(head) - 3)

  return (
    <Box key={pull.key} flexDirection="column">
      <Box>
        <Text color={pull.tone}>◉ </Text>
        <Text bold>{head}</Text>
        <Text dimColor>{` ${branch}`}</Text>
      </Box>
      {pull.parts.length > 0 && (
        <Box paddingLeft={2}>
          <Text dimColor>{fit(pull.parts.join(' · '), columns - 2)}</Text>
        </Box>
      )}
      {pull.problem !== null && (
        <Box paddingLeft={2}>
          <Text color="error">{fit(pull.problem, LONG_CELLS)}</Text>
        </Box>
      )}
    </Box>
  )
}

/** The watch: the pull requests it follows, what stops it, and how many replies wait for the person. */
function watchSection(elements: Elements, watch: WatchLines | null, columns: number) {
  const { Box, Text } = elements

  if (watch === null) return null

  return (
    <Box key="watch" flexDirection="column" marginTop={1}>
      {sectionRule(elements, `WATCH · ${plural(watch.pulls.length + watch.pullsLeftOut, 'pull request')}`, columns)}
      {watch.pulls.map(pull => pullRow(elements, pull, columns))}
      {watch.pullsLeftOut > 0 && <Text dimColor>{`${watch.pullsLeftOut} more not shown`}</Text>}
      {watch.problems.map((problem, at) => (
        <Text key={`problem-${at}`} color="error">{fit(problem, LONG_CELLS)}</Text>
      ))}
      {watch.problemsLeftOut > 0 && <Text color="error">{`${plural(watch.problemsLeftOut, 'more problem')} not shown`}</Text>}
      {watch.pending > 0 && <Text dimColor>{`${watch.pending} awaiting you`}</Text>}
    </Box>
  )
}

/** The last read of each repository's forge. */
function forgeRows({ Box, Text }: Elements, lines: readonly ForgeLine[], leftOut: number) {
  return (
    <Box key="forge" flexDirection="column" marginTop={1}>
      {lines.map(line => (
        <Text key={line.key} color={line.tone ?? undefined} dimColor={line.tone === null}>{fit(line.text, LONG_CELLS)}</Text>
      ))}
      {leftOut > 0 && <Text dimColor>{`${plural(leftOut, 'more repository')} not shown`}</Text>}
    </Box>
  )
}

/** The Work tab: the way into Needs you, this session's items with the newest unmerged one open, the items of other sessions, the checkouts no item holds, the agents no worktree was found for, the watch, and the forge. Drawn from `view` alone, at the width it gives. */
export function drawWork(elements: Elements, view: WorkView, actions: WorkActions) {
  const { Box, Text } = elements
  const { plan, columns } = view
  const shown = { unfolded: view.unfolded, columns }

  return (
    <Box flexDirection="column">
      {needsYou(elements, view.waiting, actions)}
      {plan.own.map(item => drawItem(elements, item, shown, actions))}
      {plan.others.length > 0 && <Text bold dimColor>{OTHER_SESSIONS}</Text>}
      {plan.others.map(item => drawItem(elements, item, shown, actions))}
      {plan.itemsLeftOut > 0 && <Text dimColor>{`${plan.itemsLeftOut} more ${plan.itemsLeftOut === 1 ? 'item' : 'items'} not shown`}</Text>}
      {checkoutSection(elements, plan, columns)}
      {runSection(elements, plan, columns)}
      {watchSection(elements, plan.watch, columns)}
      {forgeRows(elements, plan.forge, plan.forgeLeftOut)}
    </Box>
  )
}
