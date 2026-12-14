import type { WaitingCount } from '../pane-titles'
import type { Scope } from '../scope/model'
import { BUTTON_CHROME, sectionRule } from './card'
import { cellsOf, fit, LONG_CELLS } from './cells'
import { type Elements, plural } from './shared'
import { type ItemActions, drawItem } from './work-item'
import { FOLD_PREFIX } from './work-branches'
import { labelRow, runLine } from './work-lines'
import type { CheckoutLine, ForgeLine, OtherItem, PullLine, WatchLines, WorkPlan } from './work-plan'

/** What the tab is drawn from: what it holds, the keys that are unfolded, how many things wait in Needs you as last counted, and the columns of the pane. */
export type WorkView = { plan: WorkPlan; unfolded: ReadonlySet<string>; waiting: WaitingCount; columns: number }

/** What the tab's controls do: those of an item, going to Needs you, and attaching the session to other work or to none. */
export type WorkActions = ItemActions & { openNeedsYou: () => Promise<void>; attach: (scope: Scope) => void }

const NEEDS_YOU = 'need you ›'
const OTHER_WORK = 'Other work'
const OTHER_FOLD = `${FOLD_PREFIX}other`
const ATTACH = 'Attach'
const SHOW = 'Show'

/** The way into Needs you: how many things wait there, which is the whole tab's count, since the board cannot tell which item each belongs to. A count that is not known yet or could not be read is drawn as unknown; nothing is drawn when nothing waits. */
function needsYou({ Box, Text, Button }: Elements, waiting: WaitingCount, actions: WorkActions) {
  const count = typeof waiting === 'number' ? String(waiting) : '?'

  if (waiting === 0) return null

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

/** The checkouts no item holds. */
function checkoutSection(elements: Elements, plan: WorkPlan, columns: number) {
  const { Box, Text } = elements
  const { checkouts, checkoutsLeftOut } = plan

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
      {leftOut > 0 && <Text dimColor>{`${leftOut} more not shown`}</Text>}
    </Box>
  )
}

/** Where the search for a repository looked when it found none. */
function searchedLine({ Text }: Elements, searched: string | null) {
  return searched === null ? null : <Text key="searched" dimColor>{`No git repository in ${searched} or the folders right below it.`}</Text>
}

/** A row with a text cut to what the button beside it leaves, and the button at the end. */
function buttonRow({ Box, Text, Button }: Elements, row: { key: string; text: string; isDim: boolean; button: { key: string; label: string; press: () => void } }, columns: number) {
  const { key, text, isDim, button } = row

  return (
    <Box key={key} justifyContent="space-between">
      <Text dimColor={isDim}>{fit(text, Math.max(1, columns - cellsOf(button.label) - BUTTON_CHROME - 1))}</Text>
      <Button key={button.key} label={button.label} onPress={button.press} />
    </Box>
  )
}

/** A piece of work the session can attach to: its name, stage and repository when there are several, and the button. */
function attachRow(elements: Elements, item: OtherItem, columns: number, actions: WorkActions) {
  const text = [item.name, item.stage, item.repo].filter(part => part !== null).join(' · ')

  return buttonRow(elements, { key: item.key, text, isDim: !item.isMine, button: { key: `attach-${item.key}`, label: ATTACH, press: () => actions.attach({ kind: 'item', ...item.ref }) } }, columns)
}

/** The row for what waits in Needs you and belongs to no work, with the button that shows it by attaching to none. */
function noWorkRow(elements: Elements, count: number, columns: number, actions: WorkActions) {
  const text = `${count} waiting ${count === 1 ? 'belongs' : 'belong'} to no work`

  return buttonRow(elements, { key: 'attach-none', text, isDim: true, button: { key: 'attach-none-button', label: SHOW, press: () => actions.attach({ kind: 'none' }) } }, columns)
}

/** The words of the line over the other work: its name, how many registered items it holds, and how many things wait in Needs you outside the shown work; a count that is zero is left out, and one that could not be read is a `?`. */
function otherText({ other }: WorkPlan): string {
  const needs = other.needYou === null ? '? need you' : other.needYou > 0 ? `${other.needYou} need you` : null

  return [OTHER_WORK, other.total > 0 ? String(other.total) : null, needs].filter(part => part !== null).join(' · ')
}

/** What stands under the other work: the items to attach to, the row for what belongs to no work, and with work attached the checkouts no work holds and the agents without a worktree; the pull requests of the watch that are not the shown work's. */
function otherRows(elements: Elements, plan: WorkPlan, columns: number, actions: WorkActions) {
  const { Box, Text } = elements
  const { other, attached } = plan
  const inside = columns - 2

  return (
    <Box key="other-rows" flexDirection="column" paddingLeft={2}>
      {other.items.map(item => attachRow(elements, item, inside, actions))}
      {other.itemsLeftOut > 0 && <Text dimColor>{`${plural(other.itemsLeftOut, 'more item')} not shown`}</Text>}
      {attached !== null && other.unowned > 0 && noWorkRow(elements, other.unowned, inside, actions)}
      {attached !== null && checkoutSection(elements, plan, inside)}
      {attached !== null && runSection(elements, plan, inside)}
      {plan.pullsElsewhere.map(pull => pullRow(elements, pull, inside))}
      {plan.pullsElsewhereLeftOut > 0 && <Text dimColor>{`${plan.pullsElsewhereLeftOut} more not shown`}</Text>}
    </Box>
  )
}

/** Whether anything stands under the other work. */
function hasOther(plan: WorkPlan): boolean {
  const isAttached = plan.attached !== null

  return plan.other.items.length > 0 || plan.pullsElsewhere.length > 0 || (isAttached && (plan.other.unowned > 0 || plan.checkouts.length > 0 || plan.runs.length > 0))
}

/** The other work as one dim line that folds, or, with no work attached, as the same line, open by itself, which nothing folds. */
function otherWork(elements: Elements, view: WorkView, actions: WorkActions) {
  const { Box, Text, Button } = elements
  const { plan, columns } = view
  const text = otherText(plan)
  const isOpen = plan.attached === null || view.unfolded.has(OTHER_FOLD)

  if (!hasOther(plan)) return null

  return (
    <Box key="other" flexDirection="column" marginTop={1}>
      {plan.attached === null ? (
        <Text dimColor>{fit(text, columns)}</Text>
      ) : (
        <Button key="toggle-other" plain label={`${isOpen ? 'Fold' : 'Unfold'} ${OTHER_WORK.toLowerCase()}`} onPress={() => actions.toggle(OTHER_FOLD)}>
          <Text dimColor>{fit(`${isOpen ? '▾' : '▸'} ${text}`, columns)}</Text>
        </Button>
      )}
      {isOpen && otherRows(elements, plan, columns, actions)}
    </Box>
  )
}

/** The Work tab: the way into Needs you, the attached item as a card, the other work as one dim line that folds, the watched pull requests of the attached work, and the forge. Without attached work the checkouts no work holds and the agents without a worktree stand in its place, and the other work is open. Drawn from `view` alone, at the width it gives. */
export function drawWork(elements: Elements, view: WorkView, actions: WorkActions) {
  const { Box } = elements
  const { plan, columns } = view
  const shown = { unfolded: view.unfolded, columns }

  return (
    <Box flexDirection="column">
      {needsYou(elements, view.waiting, actions)}
      {plan.attached !== null && drawItem(elements, plan.attached, shown, actions)}
      {searchedLine(elements, plan.searched)}
      {plan.attached === null && checkoutSection(elements, plan, columns)}
      {plan.attached === null && runSection(elements, plan, columns)}
      {otherWork(elements, view, actions)}
      {watchSection(elements, plan.watch, columns)}
      {forgeRows(elements, plan.forge, plan.forgeLeftOut)}
    </Box>
  )
}
