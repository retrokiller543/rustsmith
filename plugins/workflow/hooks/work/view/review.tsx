import type { GateRow, ResultStatus, ReviewResult } from '../records'
import type { Checkout } from '../state'
import { board } from '../state'
import { type Elements, type Tone, ageOf, baseName, briefOf, reviewSummary, uniqueKeys } from './shared'

/** The mark and tone each result status is drawn with. */
const STATUS_LOOK: Record<ResultStatus, { mark: string; tone: Tone | undefined }> = {
  fail: { mark: '✗', tone: 'error' },
  manual: { mark: '?', tone: 'warning' },
  'not-applicable': { mark: '·', tone: undefined },
  'not-checked': { mark: '–', tone: 'warning' },
  pass: { mark: '✓', tone: 'success' },
}
const SHOWN: readonly ResultStatus[] = ['fail', 'manual', 'not-checked']
const OPEN_VERIFICATION = new Set(['partially-resolved', 'not-addressed'])

/** Folds or unfolds the finding or gate row with this key. */
type Toggle = (key: string) => void

/** A row with the key it is drawn and unfolded by. */
type Keyed<T> = { item: T; key: string }

/** The keyed findings and gate rows of a worktree; every key is unique across both. */
type RowKeys = { results: Keyed<ReviewResult>[]; rows: Keyed<GateRow>[] }

function where(result: ReviewResult, name = (file: string) => file): string {
  if (result.file === null) return ''

  return result.line === null ? name(result.file) : `${name(result.file)}:${result.line}`
}

/** A row's pressable head with its detail unfolded below it when its key is in `expanded`. */
function foldable({ Box, Button }: Elements, key: string, expanded: readonly string[], toggle: Toggle, head: JSX.Element, detail: JSX.Element) {
  return (
    <Box key={`row-${key}`} flexDirection="column">
      <Button key={key} plain onPress={() => toggle(key)}>
        {head}
      </Button>
      {expanded.includes(key) && (
        <Box key={`detail-${key}`} flexDirection="column" paddingLeft={4}>
          {detail}
        </Box>
      )}
    </Box>
  )
}

function resultRow(elements: Elements, { item: result, key }: Keyed<ReviewResult>, expanded: readonly string[], toggle: Toggle) {
  const { Box, Text } = elements
  const look = STATUS_LOOK[result.status]
  const location = where(result, baseName)
  const brief = briefOf(result)
  const head = (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text color={look.tone}>{`  ${look.mark} `}</Text>
        <Text bold>{result.id}</Text>
        {location !== '' && <Text dimColor>{`  ${location}`}</Text>}
      </Text>
      {brief !== '' && <Text wrap="truncate-end">{`    ${brief}`}</Text>}
    </Box>
  )
  const detail = (
    <Box flexDirection="column">
      {result.file !== null && <Text dimColor>{where(result)}</Text>}
      {result.text !== '' && <Text dimColor>{result.text}</Text>}
    </Box>
  )

  return foldable(elements, key, expanded, toggle, head, detail)
}

function isOpenRow(row: GateRow): boolean {
  return (
    row.disposition === 'open' ||
    row.disposition === 'needs-decision' ||
    (row.verification !== null && OPEN_VERIFICATION.has(row.verification))
  )
}

function gateRow(elements: Elements, { item: row, key }: Keyed<GateRow>, expanded: readonly string[], toggle: Toggle) {
  const { Box, Text } = elements
  const status = row.verification ?? row.disposition
  const head = (
    <Text wrap="truncate-end">
      <Text color={row.disposition === 'needs-decision' ? 'warning' : 'error'}>{`  ${row.id} `}</Text>
      <Text dimColor>{`${status}  `}</Text>
      {row.finding !== '' && <Text>{row.finding}</Text>}
    </Text>
  )
  const detail = (
    <Box flexDirection="column">
      {row.finding !== '' && <Text dimColor>{row.finding}</Text>}
      {row.reason !== '' && <Text dimColor>{row.reason}</Text>}
    </Box>
  )

  return foldable(elements, key, expanded, toggle, head, detail)
}

function rowKeys(checkout: Checkout, shown: readonly ReviewResult[], openRows: readonly GateRow[]): RowKeys {
  const prefix = `review:${checkout.path}`
  const keys = uniqueKeys([
    ...shown.map(result => `${prefix}:${result.id}:${result.file ?? ''}:${result.line ?? ''}`),
    ...openRows.map(row => `${prefix}:gate:${row.id}`),
  ])

  return {
    results: shown.map((item, index) => ({ item, key: keys[index] ?? '' })),
    rows: openRows.map((item, index) => ({ item, key: keys[shown.length + index] ?? '' })),
  }
}

function reviewBlock(elements: Elements, checkout: Checkout, expanded: readonly string[], toggle: Toggle) {
  const { Box, Text } = elements
  const { review, gate } = checkout.records
  const summary = reviewSummary(checkout.records)
  const shown = review?.results.filter(result => SHOWN.includes(result.status)) ?? []
  const passed = review?.results.filter(result => result.status === 'pass').length ?? 0
  const openRows = gate?.rows.filter(isOpenRow) ?? []
  const keys = rowKeys(checkout, shown, openRows)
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
      {about.length > 0 && <Text dimColor wrap="truncate-end">{`  ${about.join(' · ')}`}</Text>}
      {keys.results.map(keyed => resultRow(elements, keyed, expanded, toggle))}
      {openRows.length > 0 && <Text dimColor>{`  gate ${gate?.kind ?? 'code'}${gate?.issue ? ` for ${gate.issue}` : ''}:`}</Text>}
      {keys.rows.map(keyed => gateRow(elements, keyed, expanded, toggle))}
    </Box>
  )
}

/** The Review tab: per worktree, the last review's verdict and its open rule findings, and the gate's undecided rows. Each is one brief line, unfolded to its detail by a click. */
export function drawReview(elements: Elements, expanded: readonly string[], toggle: Toggle) {
  const { Box, Text } = elements
  const reviewed = board.checkouts.filter(checkout => checkout.records.review !== null || checkout.records.gate !== null)
  const rest = board.checkouts.filter(checkout => !reviewed.includes(checkout))

  return (
    <Box flexDirection="column">
      {reviewed.length === 0 && <Text dimColor>No worktree has a review yet. Run workflow:review or workflow:review-gate.</Text>}
      {reviewed.map(checkout => reviewBlock(elements, checkout, expanded, toggle))}
      {reviewed.length > 0 && rest.length > 0 && (
        <Text dimColor>{`Not reviewed: ${rest.map(checkout => checkout.branch ?? '(detached HEAD)').join(', ')}`}</Text>
      )}
    </Box>
  )
}
