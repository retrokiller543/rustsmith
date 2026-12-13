import type { EngineInterface } from 'claude-code'

import type { Freshness, Records, ReviewResult } from '../records'
import type { CiState, Checkout, ForgeKind, ForgeStatus, ReviewState, Run } from '../state'
import type { PullView } from '../watch/model'
import { board } from '../state'

/** The theme colours the sidebar marks states with. */
export type Tone = 'success' | 'warning' | 'error'

/** The element table of the surface being drawn. */
export type Elements = ReturnType<EngineInterface['ui']['resolve']>

export const FORGE_NAME: Record<ForgeKind, string> = { github: 'GitHub', forgejo: 'Forgejo' }
export const CI_TONE: Record<CiState, Tone> = { running: 'warning', passed: 'success', failed: 'error' }
export const REVIEW_TONE: Record<ReviewState, Tone> = {
  open: 'success',
  draft: 'warning',
  merged: 'success',
  closed: 'error',
}
export const RUN_TONE: Record<Run['status'], Tone> = {
  running: 'warning',
  completed: 'success',
  failed: 'error',
  stopped: 'error',
}

export function age(since: number): string {
  const minutes = Math.floor((Date.now() - since) / 60_000)

  if (minutes < 1) return 'now'

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

export function runsIn(path: string | null): Run[] {
  return [...board.runs.values()].filter(run => run.checkout === path)
}

/** Runs that sit under no listed worktree: none named, or one the board does not list. */
export function unplacedRuns(): Run[] {
  const listed = new Set(board.checkouts.map(checkout => checkout.path))

  return [...board.runs.values()].filter(run => run.checkout === null || !listed.has(run.checkout))
}

export function activeRuns(): number {
  return [...board.runs.values()].filter(run => run.status === 'running').length
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

/** Keys that repeat get a number, which skips any key that is taken, since the engine refuses a whole tree that repeats an element key. */
export function uniqueKeys(keys: readonly string[]): string[] {
  const taken = new Set(keys)
  const seen = new Map<string, number>()
  const used = new Set<string>()

  return keys.map(key => {
    let count = (seen.get(key) ?? 0) + 1
    let unique = count === 1 ? key : `${key}-${count}`

    while (count > 1 && (used.has(unique) || taken.has(unique))) unique = `${key}-${++count}`

    seen.set(key, count)
    used.add(unique)

    return unique
  })
}

/** A finding in one line: its summary, or else the first sentence of its text, whitespace collapsed. */
export function briefOf(result: Pick<ReviewResult, 'text' | 'summary'>): string {
  const collapse = (value: string) => value.replace(/\s+/g, ' ').trim()
  const text = collapse(result.text)

  return collapse(result.summary) || (text.match(/^.*?[.?!](?=\s+[A-Z]|$)/s)?.[0] ?? text)
}

export function forgeLine(status: ForgeStatus = { kind: 'waiting' }): string {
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

export function runRow({ Box, Text }: Elements, run: Run) {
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

export function pullParts(pull: PullView): string[] {
  return [
    pull.state === 'open' || pull.state === 'draft' ? null : pull.state,
    pull.ci === null ? null : `CI ${pull.ci}`,
    pull.unhandled > 0 ? `${pull.unhandled} new` : null,
  ].filter(part => part !== null)
}

export function pullTone(pull: PullView): Tone {
  if (pull.problem !== null || pull.ci === 'failed') return 'error'

  return pull.unhandled > 0 || pull.ci === 'running' ? 'warning' : 'success'
}

export function watchTone(): Tone {
  const tones = board.watch?.pulls.map(pullTone) ?? []

  if (tones.includes('error') || (board.watch?.problems.length ?? 0) > 0) return 'error'

  return tones.includes('warning') || (board.watch?.pending ?? 0) > 0 ? 'warning' : 'success'
}

/** A checkout's review and gate in a few words, with the tone that marks it; null when it has neither record. */
export function reviewSummary({ review, gate }: Records): { text: string; tone: Tone } | null {
  const count = (status: ReviewResult['status']) => review?.results.filter(result => result.status === status).length ?? 0
  const undecided = gate?.rows.filter(row => row.disposition === 'needs-decision').length ?? 0
  const reviewParts = [
    count('fail') > 0 ? `${count('fail')} fail` : null,
    count('manual') > 0 ? `${count('manual')} manual` : null,
    count('not-checked') > 0 ? `${count('not-checked')} not checked` : null,
  ].filter(part => part !== null)
  const parts = [
    review === null ? null : `review ${review.verdict}${reviewParts.length > 0 ? ` (${reviewParts.join(', ')})` : ''}${staleMark(review.freshness)}`,
    gate === null ? null : `gate ${gate.state}${undecided > 0 ? ` (${undecided} to decide)` : ''}${staleMark(gate.freshness)}`,
  ].filter(part => part !== null)
  const isStale = review?.freshness === 'stale' || gate?.freshness === 'stale'
  let tone: Tone = 'success'

  if (parts.length === 0) return null

  if (count('fail') > 0 || gate?.state === 'blocked') tone = 'error'
  else if (review?.verdict !== 'clear' || (gate !== null && gate.state !== 'pass') || isStale) tone = 'warning'

  return { text: parts.join(' · '), tone }
}

function staleMark(freshness: Freshness): string {
  return freshness === 'stale' ? ', stale' : ''
}

/** How long ago an ISO time was, as `age` puts it. */
export function ageOf(iso: string): string {
  const at = Date.parse(iso)

  return Number.isNaN(at) ? '' : age(at)
}

/** The heading over the work of other sessions, which is shown and not changed. */
export const OTHER_SESSIONS = 'Other sessions'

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

function reviewRow({ Box, Text }: Elements, checkout: Checkout) {
  const summary = reviewSummary(checkout.records)

  if (summary === null) return null

  return (
    <Box>
      <Text color={summary.tone}>{'  ◆ '}</Text>
      <Text dimColor>{summary.text}</Text>
    </Box>
  )
}

/** What a checkout shows under its branch: its pull request with state and CI, its review and gate, the counts of changed and unpushed files, its plan, and the runs in it. */
export function checkoutLines(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements
  const details = [
    checkout.changed > 0 ? `${checkout.changed} changed` : null,
    checkout.unpushed > 0 ? `${checkout.unpushed} unpushed` : null,
    checkout.plan === null ? null : `plan ${checkout.plan.done}/${checkout.plan.total}`,
  ].filter(part => part !== null)

  return (
    <Box flexDirection="column">
      {pullRequestRow(elements, checkout.path)}
      {reviewRow(elements, checkout)}
      {details.length > 0 && <Text dimColor>{`  ${details.join(' · ')}`}</Text>}
      {runsIn(checkout.path).map(run => runRow(elements, run))}
    </Box>
  )
}
