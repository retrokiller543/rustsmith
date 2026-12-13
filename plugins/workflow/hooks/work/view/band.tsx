import { itemStage } from '../items/facts'
import type { PullView } from '../watch/model'
import { board, checkoutsByRepo } from '../state'
import { type Elements, type Tone, activeRuns, plural, pullParts, reviewSummary, watchTone } from './shared'

const SEPARATOR = ' · '
const BAND_MARK = 2
const BAND_TAIL = '  /work'.length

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
  const failedReads = pulls.flatMap(pull => (pull.problem === null ? [] : [only === undefined ? `#${pull.number} ${pull.problem}` : pull.problem]))
  const problems = [...failedReads, ...(watch?.problems ?? [])]

  if (pulls.length === 0) return problems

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

function bandTone(): Tone {
  const ci = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').map(pr => pr.ci)
  const isForgeDown = [...board.forge.values()].some(status => status.kind === 'error')
  const reviews = reviewTones()

  if (ci.includes('failed') || isForgeDown || watchTone() === 'error' || reviews.includes('error')) return 'error'

  const isBusy = activeRuns() > 0 || ci.includes('running') || watchTone() === 'warning' || reviews.includes('warning')

  return isBusy ? 'warning' : 'success'
}

function reviewTones(): Tone[] {
  return board.checkouts.flatMap(checkout => {
    const summary = reviewSummary(checkout.records)

    return summary === null ? [] : [summary.tone]
  })
}

function reviewCounts(): string[] {
  const tones = reviewTones()
  const failing = tones.filter(tone => tone === 'error').length
  const open = tones.filter(tone => tone === 'warning').length

  return [failing > 0 ? `${failing} review failing` : null, open > 0 ? `${open} review open` : null].filter(part => part !== null)
}

/** The stage of the newest work this session registered, in a few characters; null without any. */
function newestStage(): string | null {
  const newest = board.items.filter(entry => entry.isMine).at(-1)

  return newest === undefined ? null : `at ${itemStage(newest)}`
}

/** The parts of the band that fit `columns`: all of them, or without the stage when the line would be wider; the stage stays when it is all there is. */
function fitted(parts: readonly string[], columns: number): string[] {
  const stage = newestStage()
  const all = stage === null ? parts : [...parts, stage]
  const width = BAND_MARK + all.join(SEPARATOR).length + BAND_TAIL

  return width > columns && parts.length > 0 ? [...parts] : [...all]
}

export function drawBand({ Box, Text }: Elements, columns = Infinity) {
  const open = [...board.pullRequests.values()].filter(pr => pr.state === 'open' || pr.state === 'draft').length
  const active = activeRuns()
  const repos = checkoutsByRepo().size
  const parts = [
    repos > 1 ? plural(repos, 'repo') : null,
    board.checkouts.length > 0 ? plural(board.checkouts.length, 'worktree') : null,
    open > 0 ? `${open} open PR${open === 1 ? '' : 's'}` : null,
    active > 0 ? `${active} implementing` : null,
    ...reviewCounts(),
    ...watchSummary(),
  ].filter(part => part !== null)

  return (
    <Box>
      <Text color={bandTone()}>● </Text>
      <Text>{fitted(parts, columns).join(SEPARATOR)}</Text>
      <Text dimColor>{'  /work'}</Text>
    </Box>
  )
}

export function isBandWanted(): boolean {
  const hasReview = reviewTones().length > 0

  return board.checkouts.length > 1 || board.pullRequests.size > 0 || activeRuns() > 0 || board.watch !== null || hasReview || newestStage() !== null
}
