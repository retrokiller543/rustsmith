import type { Checkout } from '../state'
import type { PullView } from '../watch/model'
import { board, checkoutsByRepo } from '../state'
import { claimedPaths, drawItems } from './items'
import { type Elements, baseName, checkoutLines, forgeLine, pullParts, pullTone, runRow, unplacedRuns } from './shared'

function pullBlock({ Box, Text }: Elements, pull: PullView) {
  const parts = pullParts(pull)

  return (
    <Box key={`pull-${pull.number}`} flexDirection="column">
      <Box>
        <Text color={pullTone(pull)}>◉ </Text>
        <Text bold>{`Watching #${pull.number}`}</Text>
        <Text dimColor>{` ${pull.branch}`}</Text>
      </Box>
      {parts.length > 0 && <Text dimColor>{`  ${parts.join(' · ')}`}</Text>}
      {pull.problem !== null && <Text color="error">{`  ${pull.problem}`}</Text>}
    </Box>
  )
}

function watchBlock(elements: Elements) {
  const { Box, Text } = elements
  const watch = board.watch

  if (watch === null) return null

  return (
    <Box flexDirection="column" marginBottom={1}>
      {watch.pulls.map(pull => pullBlock(elements, pull))}
      {watch.pending > 0 && <Text dimColor>{`  ${watch.pending} awaiting you`}</Text>}
      {watch.problems.map(problem => (
        <Text key={problem} color="error">
          {problem}
        </Text>
      ))}
    </Box>
  )
}

function checkoutBlock(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements

  return (
    <Box key={checkout.path} flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold={checkout.isCurrent}>{checkout.branch ?? '(detached HEAD)'}</Text>
        {checkout.isCurrent && <Text color="success">{'  ← you are here'}</Text>}
      </Box>
      {checkoutLines(elements, checkout)}
    </Box>
  )
}

function notFound({ Text }: Elements) {
  const where = board.searched.length === 0 ? 'the session directory' : board.searched.join(' or ')

  return <Text dimColor>{`No git repository in ${where} or the folders right below it.`}</Text>
}

function repoBlock(elements: Elements, repo: string, checkouts: readonly Checkout[], isOnly: boolean) {
  const { Box, Text } = elements
  const forge = <Text dimColor>{forgeLine(board.forge.get(repo))}</Text>

  if (isOnly) return [...checkouts.map(checkout => checkoutBlock(elements, checkout)), <Box key="forge">{forge}</Box>]

  return (
    <Box key={repo} flexDirection="column" marginBottom={1}>
      <Text bold>{baseName(repo)}</Text>
      {checkouts.map(checkout => checkoutBlock(elements, checkout))}
      {forge}
    </Box>
  )
}

export function drawPane(elements: Elements) {
  const { Box, Text } = elements
  const unplaced = unplacedRuns()
  const claimed = claimedPaths()
  const repos = [...checkoutsByRepo()]

  return (
    <Box flexDirection="column">
      {watchBlock(elements)}
      {drawItems(elements)}
      {repos.length === 0 && notFound(elements)}
      {repos.map(([repo, checkouts]) => repoBlock(elements, repo, checkouts.filter(checkout => !claimed.has(checkout.path)), repos.length === 1))}
      {unplaced.length > 0 && (
        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Other implementers</Text>
          {unplaced.map(run => runRow(elements, run))}
        </Box>
      )}
    </Box>
  )
}
