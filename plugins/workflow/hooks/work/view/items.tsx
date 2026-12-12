import { branchFacts, checkoutOfBranch, itemStage } from '../items/facts'
import type { WorkBranch } from '../items/model'
import { branchesIn, itemId, itemName } from '../items/model'
import { type Stage, branchStage, redReasons } from '../items/stages'
import { plain } from '../one-line'
import { safeLine } from '../ship/model'
import type { BoardItem } from '../state'
import { board } from '../state'
import { type Elements, type Tone, OTHER_SESSIONS, checkoutLines } from './shared'

const STACK_INDENT = '  '
const BRANCH_INDENT = '    '
const ACT_BRANCH_INDENT = '  '

/** A text from a branch, a plan or an agent as one safe, plain line. */
function clean(text: string): string {
  return plain(safeLine(text))
}

function stageName(stage: Stage): string {
  return stage.charAt(0).toUpperCase() + stage.slice(1)
}

/** The paths of the checkouts that belong to a registered branch, which the Work tab shows under their item and not again among the others. */
export function claimedPaths(): Set<string> {
  const checkouts = board.items.flatMap(({ item }) => branchesIn(item).map(checkoutOfBranch))

  return new Set(checkouts.flatMap(checkout => (checkout === null ? [] : [checkout.path])))
}

/** One branch of an item: its name and stage on one line, then, when it has a worktree, what that shows, and what holds its pull request back from green. */
function branchBlock(elements: Elements, entry: BoardItem, branch: WorkBranch, indent: string) {
  const { Box, Text } = elements
  const facts = branchFacts(entry, branch)
  const stage = branchStage(facts)
  const checkout = checkoutOfBranch(branch)
  const reasons = stage === 'green' && facts.pull !== null ? redReasons(facts.pull) : []
  const isHeld = reasons.length > 0
  const tone: Tone | undefined = isHeld ? (facts.pull?.ci === 'failed' ? 'error' : 'warning') : stage === 'merged' ? 'success' : undefined
  const isDim = !entry.isMine

  return (
    <Box key={`branch-${branch.name}`} flexDirection="column">
      <Text wrap="truncate-end">
        <Text bold={checkout?.isCurrent === true} dimColor={isDim}>{`${indent}${clean(branch.name)}`}</Text>
        <Text color={tone}>{`  ${stageName(stage)}${isHeld ? ' · held' : ''}`}</Text>
        {checkout?.isCurrent === true && <Text color="success">{'  ← you are here'}</Text>}
      </Text>
      {checkout !== null && (
        <Box flexDirection="column" paddingLeft={indent.length}>
          {checkoutLines(elements, checkout)}
        </Box>
      )}
      {isHeld && <Text dimColor wrap="truncate-end">{`${indent}  held: ${reasons.join(' · ')}`}</Text>}
    </Box>
  )
}

/** One registered item: a plan with its name, stage, stacks and their branches in order; an act with its goal and its one branch. */
function itemBlock(elements: Elements, entry: BoardItem) {
  const { Box, Text } = elements
  const { item, isMine } = entry
  const name = clean(itemName(item))

  return (
    <Box key={`item-${itemId(item)}`} flexDirection="column" marginBottom={1}>
      <Text wrap="truncate-end">
        <Text bold dimColor={!isMine}>{name}</Text>
        {item.kind === 'plan' && <Text>{`  ${stageName(itemStage(entry))}`}</Text>}
      </Text>
      {item.kind === 'act' && branchBlock(elements, entry, item.branch, ACT_BRANCH_INDENT)}
      {item.kind === 'plan' &&
        item.stacks.map(stack => (
          <Box key={`stack-${stack.name}`} flexDirection="column">
            <Text dimColor wrap="truncate-end">{`${STACK_INDENT}${clean(stack.name)} · on ${clean(stack.base)}`}</Text>
            {stack.branches.map(branch => branchBlock(elements, entry, branch, BRANCH_INDENT))}
          </Box>
        ))}
    </Box>
  )
}

/** The registered work of the Work tab: this session's plans, then its small work, then, read-only under their own heading, what other sessions hold. */
export function drawItems(elements: Elements) {
  const { Box, Text } = elements
  const own = board.items.filter(entry => entry.isMine)
  const others = board.items.filter(entry => !entry.isMine)
  const plansFirst = [...own.filter(entry => entry.item.kind === 'plan'), ...own.filter(entry => entry.item.kind === 'act')]

  return (
    <Box flexDirection="column">
      {plansFirst.map(entry => itemBlock(elements, entry))}
      {others.length > 0 && <Text bold dimColor>{OTHER_SESSIONS}</Text>}
      {others.map(entry => itemBlock(elements, entry))}
    </Box>
  )
}
