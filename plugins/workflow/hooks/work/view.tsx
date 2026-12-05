import type { EngineInterface } from 'claude-code'

import type { Checkout, CiState, ForgeKind, ReviewState, Run } from './state'
import { board } from './state'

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

export function forgeLine(): string {
  const status = board.forge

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

function pullRequestRow({ Box, Text }: Elements, branch: string | null) {
  const pullRequest = branch === null ? undefined : board.pullRequests.get(branch)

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

function watchParts(): string[] {
  const watch = board.watch

  if (watch === null) return []

  return [
    watch.state === 'open' || watch.state === 'draft' ? null : watch.state,
    watch.ci === null ? null : `CI ${watch.ci}`,
    watch.unhandled > 0 ? `${watch.unhandled} new` : null,
    watch.pending > 0 ? `${watch.pending} awaiting you` : null,
  ].filter(part => part !== null)
}

function watchTone(): Tone {
  const watch = board.watch

  if (watch === null) return 'success'

  if (watch.problem !== null || watch.ci === 'failed') return 'error'

  return watch.unhandled > 0 || watch.pending > 0 || watch.ci === 'running' ? 'warning' : 'success'
}

function watchBlock({ Box, Text }: Elements) {
  const watch = board.watch

  if (watch === null) return null

  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={watchTone()}>◉ </Text>
        <Text bold>{`Watching #${watch.number}`}</Text>
        <Text dimColor>{` ${watch.branch}`}</Text>
      </Box>
      {watchParts().length > 0 && <Text dimColor>{`  ${watchParts().join(' · ')}`}</Text>}
      {watch.problem !== null && <Text color="error">{`  ${watch.problem}`}</Text>}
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
      {pullRequestRow(elements, checkout.branch)}
      {details.length > 0 && <Text dimColor>{`  ${details.join(' · ')}`}</Text>}
      {runsIn(checkout.path).map(run => runRow(elements, run))}
    </Box>
  )
}

export function drawPane(elements: Elements) {
  const { Box, Text } = elements
  const unplaced = runsIn(null)

  return (
    <Box flexDirection="column">
      {watchBlock(elements)}
      {board.checkouts.length === 0 && <Text dimColor>Not inside a git repository.</Text>}
      {board.checkouts.map(checkout => checkoutBlock(elements, checkout))}
      {unplaced.length > 0 && (
        <Box flexDirection="column" marginBottom={1}>
          <Text bold>Other implementers</Text>
          {unplaced.map(run => runRow(elements, run))}
        </Box>
      )}
      <Text dimColor>{forgeLine()}</Text>
    </Box>
  )
}

function bandTone(): Tone {
  const ci = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').map(pr => pr.ci)

  if (ci.includes('failed') || board.forge.kind === 'error' || watchTone() === 'error') return 'error'

  return activeRuns() > 0 || ci.includes('running') || watchTone() === 'warning' ? 'warning' : 'success'
}

export function drawBand({ Box, Text }: Elements) {
  const open = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').length
  const active = activeRuns()
  const parts = [
    plural(board.checkouts.length, 'worktree'),
    open > 0 ? `${open} open PR${open === 1 ? '' : 's'}` : null,
    active > 0 ? `${active} implementing` : null,
    board.watch === null ? null : [`watching #${board.watch.number}`, ...watchParts()].join(' '),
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
