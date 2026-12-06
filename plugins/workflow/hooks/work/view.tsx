import type { EngineInterface } from 'claude-code'

import type { Checkout, CiState, ForgeKind, ForgeStatus, ReviewState, Run } from './state'
import type { PullView } from './watch/model'
import { board, checkoutsByRepo } from './state'

/** The theme colours the sidebar marks states with. */
type Tone = 'success' | 'warning' | 'error'

/** The element table of the surface being drawn. */
export type Elements = ReturnType<EngineInterface['ui']['resolve']>

const FORGE_NAME: Record<ForgeKind, string> = { github: 'GitHub', forgejo: 'Forgejo' }
const CI_TONE: Record<CiState, Tone> = { running: 'warning', passed: 'success', failed: 'error' }
const REVIEW_TONE: Record<ReviewState, Tone> = {
  open: 'success',
  draft: 'warning',
  merged: 'success',
  closed: 'error',
}
const RUN_TONE: Record<Run['status'], Tone> = {
  running: 'warning',
  completed: 'success',
  failed: 'error',
  stopped: 'error',
}

function age(since: number): string {
  const minutes = Math.floor((Date.now() - since) / 60_000)

  if (minutes < 1) return 'now'

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function runsIn(path: string | null): Run[] {
  return [...board.runs.values()].filter(run => run.checkout === path)
}

function activeRuns(): number {
  return [...board.runs.values()].filter(run => run.status === 'running').length
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

function forgeLine(status: ForgeStatus = { kind: 'waiting' }): string {
  switch (status.kind) {
    case 'waiting':
      return 'reading pull requests…'
    case 'no-origin':
      return 'no origin remote'
    case 'unknown-host':
      return `${status.host}: no gh or tea login for this host`
    case 'error':
      return `${FORGE_NAME[status.forge]} unreachable (${status.message})`
    case 'ok':
      return `${FORGE_NAME[status.forge]} · read ${age(status.readAt)}${age(status.readAt) === 'now' ? '' : ' ago'}`
  }
}

function runRow({ Box, Text }: Elements, run: Run) {
  const isActive = run.status === 'running'
  const doing = isActive ? (run.lastTool ?? 'starting') : run.status

  return (
    <Box key={run.agentId}>
      <Text color={RUN_TONE[run.status]}>{'  ⚙ '}</Text>
      <Text dimColor={!isActive}>
        {run.tier} · {run.label} · {doing} · {age(run.startedAt)}
      </Text>
    </Box>
  )
}

function pullRequestRow({ Box, Text }: Elements, path: string) {
  const pullRequest = board.pullRequests.get(path)

  if (pullRequest === undefined) return <Text dimColor>{'  no pull request'}</Text>

  return (
    <Box>
      <Text>{`  #${pullRequest.number} `}</Text>
      <Text color={REVIEW_TONE[pullRequest.state]}>{pullRequest.state}</Text>
      {pullRequest.ci !== null && (
        <>
          <Text dimColor>{' · '}</Text>
          <Text color={CI_TONE[pullRequest.ci]}>●</Text>
          <Text dimColor>{` CI ${pullRequest.ci}`}</Text>
        </>
      )}
      {pullRequest.comments > 0 && <Text dimColor>{` · ${plural(pullRequest.comments, 'comment')}`}</Text>}
    </Box>
  )
}

function pullParts(pull: PullView): string[] {
  return [
    pull.state === 'open' || pull.state === 'draft' ? null : pull.state,
    pull.ci === null ? null : `CI ${pull.ci}`,
    pull.unhandled > 0 ? `${pull.unhandled} new` : null,
  ].filter(part => part !== null)
}

function pullTone(pull: PullView): Tone {
  if (pull.problem !== null || pull.ci === 'failed') return 'error'

  return pull.unhandled > 0 || pull.ci === 'running' ? 'warning' : 'success'
}

function watchTone(): Tone {
  const tones = board.watch?.pulls.map(pullTone) ?? []

  if (tones.includes('error')) return 'error'

  return tones.includes('warning') || (board.watch?.pending ?? 0) > 0 ? 'warning' : 'success'
}

/** The watch in a few words for the band: the pull request itself when there is one, counts when there are several. */
function watchSummary(): string[] {
  const watch = board.watch
  const pulls = watch?.pulls ?? []
  const only = pulls.length === 1 ? pulls[0] : undefined
  const count = (isCounted: (pull: PullView) => boolean) => pulls.filter(isCounted).length
  const failed = count(pull => pull.ci === 'failed')
  const ended = count(pull => pull.state === 'merged' || pull.state === 'closed')
  const unhandled = pulls.reduce((sum, pull) => sum + pull.unhandled, 0)
  const pending = watch === null || watch.pending === 0 ? [] : [`${watch.pending} awaiting you`]
  const problems = pulls.flatMap(pull => (pull.problem === null ? [] : [only === undefined ? `#${pull.number} ${pull.problem}` : pull.problem]))

  if (watch === null || pulls.length === 0) return []

  if (only !== undefined) return [[`watching #${only.number}`, ...pullParts(only), ...pending].join(' '), ...problems]

  const parts = [
    `watching ${pulls.length} PRs`,
    failed > 0 ? `${failed} CI failed` : null,
    ended > 0 ? `${ended} ended` : null,
    unhandled > 0 ? `${unhandled} new` : null,
    ...pending,
  ].filter(part => part !== null)

  return [parts.join(' '), ...problems]
}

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
    </Box>
  )
}

function checkoutBlock(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements
  const details = [
    checkout.changed > 0 ? `${checkout.changed} changed` : null,
    checkout.unpushed > 0 ? `${checkout.unpushed} unpushed` : null,
    checkout.plan === null ? null : `plan ${checkout.plan.done}/${checkout.plan.total}`,
  ].filter(part => part !== null)

  return (
    <Box key={checkout.path} flexDirection="column" marginBottom={1}>
      <Box>
        <Text bold={checkout.isCurrent}>{checkout.branch ?? '(detached HEAD)'}</Text>
        {checkout.isCurrent && <Text color="success">{'  ← you are here'}</Text>}
      </Box>
      {pullRequestRow(elements, checkout.path)}
      {details.length > 0 && <Text dimColor>{`  ${details.join(' · ')}`}</Text>}
      {runsIn(checkout.path).map(run => runRow(elements, run))}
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
  const unplaced = runsIn(null)
  const repos = [...checkoutsByRepo()]

  return (
    <Box flexDirection="column">
      {watchBlock(elements)}
      {repos.length === 0 && notFound(elements)}
      {repos.map(([repo, checkouts]) => repoBlock(elements, repo, checkouts, repos.length === 1))}
      {unplaced.length > 0 && (
        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Other implementers</Text>
          {unplaced.map(run => runRow(elements, run))}
        </Box>
      )}
    </Box>
  )
}

function bandTone(): Tone {
  const ci = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').map(pr => pr.ci)

  const isForgeDown = [...board.forge.values()].some(status => status.kind === 'error')

  if (ci.includes('failed') || isForgeDown || watchTone() === 'error') return 'error'

  return activeRuns() > 0 || ci.includes('running') || watchTone() === 'warning' ? 'warning' : 'success'
}

export function drawBand({ Box, Text }: Elements) {
  const open = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').length
  const active = activeRuns()
  const repos = checkoutsByRepo().size
  const parts = [
    repos > 1 ? plural(repos, 'repo') : null,
    board.checkouts.length > 0 ? plural(board.checkouts.length, 'worktree') : null,
    open > 0 ? `${open} open PR${open === 1 ? '' : 's'}` : null,
    active > 0 ? `${active} implementing` : null,
    ...watchSummary(),
  ].filter(part => part !== null)

  return (
    <Box>
      <Text color={bandTone()}>● </Text>
      <Text>{parts.join(' · ')}</Text>
      <Text dimColor>{'  /work'}</Text>
    </Box>
  )
}

export function isBandWanted(): boolean {
  return board.checkouts.length > 1 || board.pullRequests.size > 0 || activeRuns() > 0 || board.watch !== null
}
