import type { GateRow, ResultStatus, ReviewResult } from '../records'
import type { Checkout } from '../state'
import { board } from '../state'
import { type Elements, type Tone, ageOf, reviewSummary } from './shared'

/** The mark and tone each result status is drawn with. */
const STATUS_LOOK: Record<ResultStatus, { mark: string; tone: Tone | undefined }> = {
  fail: { mark: '✗', tone: 'error' },
  manual: { mark: '?', tone: 'warning' },
  'not-checked': { mark: '–', tone: 'warning' },
  pass: { mark: '✓', tone: 'success' },
}
const SHOWN: readonly ResultStatus[] = ['fail', 'manual', 'not-checked']
const OPEN_VERIFICATION = new Set(['partially-resolved', 'not-addressed'])

function where(result: ReviewResult): string {
  if (result.file === null) return ''

  return result.line === null ? ` ${result.file}` : ` ${result.file}:${result.line}`
}

function resultRow({ Box, Text }: Elements, result: ReviewResult, index: number) {
  const look = STATUS_LOOK[result.status]

  return (
    <Box key={`result-${index}`}>
      <Text color={look.tone}>{`  ${look.mark} `}</Text>
      <Text bold>{result.id}</Text>
      <Text dimColor>{where(result)}</Text>
      <Text>{result.text === '' ? '' : ` ${result.text}`}</Text>
    </Box>
  )
}

function isOpenRow(row: GateRow): boolean {
  return row.disposition === 'needs-decision' || (row.verification !== null && OPEN_VERIFICATION.has(row.verification))
}

function gateRow({ Box, Text }: Elements, row: GateRow) {
  const status = row.verification ?? row.disposition

  return (
    <Box key={`gate-${row.id}`}>
      <Text color={row.disposition === 'needs-decision' ? 'warning' : 'error'}>{`  ${row.id} `}</Text>
      <Text dimColor>{`${status} `}</Text>
      <Text>{row.finding}</Text>
    </Box>
  )
}

function reviewBlock(elements: Elements, checkout: Checkout) {
  const { Box, Text } = elements
  const { review, gate } = checkout.records
  const summary = reviewSummary(checkout.records)
  const shown = review?.results.filter(result => SHOWN.includes(result.status)) ?? []
  const passed = review?.results.filter(result => result.status === 'pass').length ?? 0
  const openRows = gate?.rows.filter(isOpenRow) ?? []
  const about = [
    review === null ? null : `${review.scope} · reviewed ${ageOf(review.at)}`,
    passed > 0 ? `${passed} passed` : null,
    review !== null && review.failedTools.length > 0 ? `failed to run: ${review.failedTools.join(', ')}` : null,
  ].filter(part => part !== null && part !== '')

  return (
    <Box key={`review-${checkout.path}`} flexDirection="column" marginBottom={1}>
      <Text bold={checkout.isCurrent}>{checkout.branch ?? '(detached HEAD)'}</Text>
      {summary === null && <Text dimColor>{'  no review yet'}</Text>}
      {summary !== null && <Text color={summary.tone}>{`  ${summary.text}`}</Text>}
      {about.length > 0 && <Text dimColor>{`  ${about.join(' · ')}`}</Text>}
      {shown.map((result, index) => resultRow(elements, result, index))}
      {openRows.length > 0 && <Text dimColor>{`  gate ${gate?.kind ?? 'code'}${gate?.issue ? ` for ${gate.issue}` : ''}:`}</Text>}
      {openRows.map(row => gateRow(elements, row))}
    </Box>
  )
}

/** The Review tab: per worktree, the last review's verdict and its open rule findings, and the gate's undecided rows. */
export function drawReview(elements: Elements) {
  const { Box, Text } = elements
  const reviewed = board.checkouts.filter(checkout => checkout.records.review !== null || checkout.records.gate !== null)
  const rest = board.checkouts.filter(checkout => !reviewed.includes(checkout))

  return (
    <Box flexDirection="column">
      {reviewed.length === 0 && <Text dimColor>No worktree has a review yet. Run workflow:review or workflow:review-gate.</Text>}
      {reviewed.map(checkout => reviewBlock(elements, checkout))}
      {reviewed.length > 0 && rest.length > 0 && (
        <Text dimColor>{`Not reviewed: ${rest.map(checkout => checkout.branch ?? '(detached HEAD)').join(', ')}`}</Text>
      )}
    </Box>
  )
}
