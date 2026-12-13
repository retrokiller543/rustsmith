import type { RenderElement } from 'claude-code'

import { isOpenGate, locationOf } from '../gate/model'
import { MAX_PATH_CHARACTERS } from '../findings/excerpt'
import type { LeadMessage } from '../lead-message'
import type { GateRow, GateState, ResultStatus, ReviewRecord } from '../records'
import { type CardTone, card, chip, placeLink, sectionRule, splitBar } from './card'
import { fitted } from './cells'
import { codeId } from './finding-code'
import { innerColumns } from './inbox-card'
import { shownLine } from './plan-text'
import { type Block, type Finding, type ReviewPlan, type Row, type Subject, LIMITS, LINE_ROWS, bodyOf, bodyOfRow, idOf, lineOf, nameOf, openLineOf } from './review-plan'
import { type Elements, ageOf, baseName, plural, reviewSummary } from './shared'

/** What the tab's controls do: open a finding or gate row, turn to another part of its text, go to the card in Needs you that answers a finding or gate row, and tell the lead something. */
export type ReviewActions = {
  open: (key: string) => void
  turn: (key: string, part: number) => void
  answer: (key: string) => void
  tell: (message: LeadMessage) => void
}

/** What the tab is drawn from: what of the reviews it draws, the key of the open finding or gate row, the part each text is turned to, the open item's texts as they are drawn, the keys of what has a card in Needs you, why that could not be read when it could not, and the pane's columns. */
export type ReviewView = {
  plan: ReviewPlan
  open: string | null
  parts: Readonly<Record<string, number>>
  texts: ReadonlyMap<string, RenderElement>
  waits: ReadonlySet<string>
  unread: string | null
  columns: number
}

/** The word on the chip of a finding and the colour of its card. */
type Look = { label: string; tone: CardTone }

const LOOKS: Record<ResultStatus, Look> = {
  fail: { label: 'FAIL', tone: 'error' },
  manual: { label: 'MANUAL', tone: 'warning' },
  'not-checked': { label: 'NOT CHECKED', tone: 'warning' },
  pass: { label: 'PASS', tone: 'success' },
  'not-applicable': { label: 'NOT APPLICABLE', tone: 'warning' },
}
const NOT_RUN: Look = { label: 'NOT RUN', tone: 'warning' }
const VERDICTS = { clear: { word: 'CLEAR', tone: 'success' }, failing: { word: 'FAIL', tone: 'error' }, empty: { word: 'EMPTY', tone: 'warning' } } as const
const GATE_TONES: Record<GateState, CardTone> = { ledger: 'warning', fixing: 'warning', verifying: 'warning', pass: 'success', blocked: 'error' }
const SEPARATOR = ' · '
const EMPTY = 'No worktree has a review yet. Run workflow:review or workflow:review-gate.'

/** A text as one drawn line of at most `columns` cells. */
function fit(text: string, columns: number): string {
  return fitted(shownLine(text), columns)
}

/** How long ago a time was, in words; empty when it cannot be read. */
function ago(iso: string): string {
  const age = ageOf(iso)

  return age === '' ? '' : age === 'now' ? 'just now' : `${age} ago`
}

/** The chip and card colour of a finding. */
function lookOf(subject: Subject): Look {
  return subject.kind === 'tool' ? NOT_RUN : LOOKS[subject.result.status]
}

/** The chip and the name of a finding, with its place on the right when it has one. */
function findingHead(elements: Elements, { subject }: Finding, place: RenderElement | string, columns: number) {
  const { Box, Text } = elements
  const { label, tone } = lookOf(subject)

  return (
    <Box flexWrap="wrap" columnGap={1} justifyContent="space-between">
      <Box columnGap={1}>
        <Box flexShrink={0}>{chip(elements, label, tone)}</Box>
        <Text bold>{fit(idOf(subject), columns - label.length - 3)}</Text>
      </Box>
      {typeof place === 'string' ? place !== '' && <Text dimColor>{fit(place, columns)}</Text> : place}
    </Box>
  )
}

/** A finding that is not open: its chip, name and place, and its line; pressing it anywhere opens it. */
function foldedFinding(elements: Elements, finding: Finding, columns: number, actions: ReviewActions) {
  const { Box, Text, Button } = elements
  const { key, subject } = finding
  const place = subject.kind === 'result' ? (locationOf(subject.result, baseName) ?? '') : ''
  const line = fit(lineOf(subject), columns)

  return card(
    elements,
    { id: key, tone: lookOf(subject).tone, isFocused: false },
    <Button key={key} plain label={fit(`${idOf(subject)} ${line}`, columns)} onPress={() => actions.open(key)}>
      <Box flexDirection="column">
        {findingHead(elements, finding, place, columns)}
        {line !== '' && <Text dimColor>{line}</Text>}
      </Box>
    </Button>,
  )
}

/** Back and Next over a text of several parts, with the number of the part. */
function turning({ Box, Text, Button }: Elements, key: string, { at, count }: { at: number; count: number }, actions: ReviewActions) {
  return (
    <Box key={`parts-${key}`} flexWrap="wrap" columnGap={1}>
      <Text dimColor>{`part ${at + 1} of ${count}`}</Text>
      {at > 0 && <Button key={`back-${key}`} label="Back" onPress={() => actions.turn(key, at - 1)} />}
      {at < count - 1 && <Button key={`next-${key}`} label="Next" onPress={() => actions.turn(key, at + 1)} />}
    </Box>
  )
}

/** The way to answer an item in Needs you, when it waits there. */
function answering({ Button }: Elements, key: string, view: ReviewView, actions: ReviewActions) {
  return view.waits.has(key) && <Button key={`answer-${key}`} plain label="Answer in Needs you  ›" onPress={() => actions.answer(key)} />
}

/** The open finding: its place as a link, its line on up to three rows, its text as Markdown when the line does not say it whole, its code, and the way to answer it in Needs you when it waits there. */
function openFinding(elements: Elements, { checkout }: Block, finding: Finding, view: ReviewView, actions: ReviewActions) {
  const { Box, Text } = elements
  const { key, subject } = finding
  const columns = innerColumns(view.columns)
  const result = subject.kind === 'result' ? subject.result : null
  const file = result?.file ?? null
  const place = file !== null && file.length <= MAX_PATH_CHARACTERS ? placeLink(elements, { worktree: checkout.path, file, line: result?.line ?? null }) : ''
  const body = result === null ? null : bodyOf(result, view.parts[key] ?? 0, columns)
  const line = openLineOf(subject, columns)

  return card(
    elements,
    { id: key, tone: lookOf(subject).tone, isFocused: true },
    <Box flexDirection="column">
      {findingHead(elements, finding, place, columns)}
      {line !== '' && <Text bold>{line}</Text>}
      {body !== null && (
        <Box key={`body-${key}`} flexDirection="column" marginTop={1}>
          {view.texts.get(`body-${key}`)}
          {body.count > 1 && turning(elements, key, body, actions)}
        </Box>
      )}
      {view.texts.get(codeId(key))}
      {answering(elements, key, view, actions)}
    </Box>,
  )
}

/** The chip, id and status of a gate row. */
function gateHead(elements: Elements, { row }: Row, tone: CardTone, columns: number) {
  const { Box, Text } = elements

  return (
    <Box columnGap={1}>
      <Box flexShrink={0}>{chip(elements, 'GATE', tone)}</Box>
      <Text bold>{fit(row.id, columns)}</Text>
      <Text dimColor>{fit(row.verification ?? row.disposition, columns)}</Text>
    </Box>
  )
}

/** The look of a gate row's card: a row that waits for the person is a warning, any other an error. */
function toneOfRow({ row }: Row): CardTone {
  return row.disposition === 'needs-decision' ? 'warning' : 'error'
}

/** A gate row that is not open: its id and status, its finding and its reason cut at three rows each; pressing it anywhere but the way to Needs you opens it. */
function foldedRow(elements: Elements, gate: Row, view: ReviewView, actions: ReviewActions) {
  const { Box, Text, Button } = elements
  const { key, row } = gate
  const columns = innerColumns(view.columns)
  const tone = toneOfRow(gate)

  return card(
    elements,
    { id: key, tone, isFocused: false },
    <Box flexDirection="column">
      <Button key={key} plain label={fit(`${row.id} ${row.finding || row.reason}`, columns)} onPress={() => actions.open(key)}>
        <Box flexDirection="column">
          {gateHead(elements, gate, tone, columns)}
          {row.finding !== '' && <Text>{fitted(shownLine(row.finding), columns * LINE_ROWS)}</Text>}
          {row.reason !== '' && <Text dimColor>{fitted(shownLine(row.reason), columns * LINE_ROWS)}</Text>}
        </Box>
      </Button>
      {answering(elements, key, view, actions)}
    </Box>,
  )
}

/** A gate row that is open: its id and status, its finding and its reason whole as Markdown, turned through in parts when long, and the way to Needs you when it waits there. */
function openRow(elements: Elements, gate: Row, view: ReviewView, actions: ReviewActions) {
  const { Box } = elements
  const { key, row } = gate
  const body = bodyOfRow(row, view.parts[key] ?? 0)
  const tone = toneOfRow(gate)

  return card(
    elements,
    { id: key, tone, isFocused: true },
    <Box flexDirection="column">
      {gateHead(elements, gate, tone, innerColumns(view.columns))}
      {(body.finding !== null || body.reason !== null) && (
        <Box key={`body-${key}`} flexDirection="column" marginTop={1}>
          {body.finding !== null && view.texts.get(`finding-${key}`)}
          {body.reason !== null && view.texts.get(`reason-${key}`)}
          {body.count > 1 && turning(elements, key, body, actions)}
        </Box>
      )}
      {answering(elements, key, view, actions)}
    </Box>,
  )
}

/** What a review that has no line passed, failed, left to a person or left unchecked says of itself: the lines that did not apply, the tools that failed to run, or that no rule applied. */
function nothingOpen({ results, failedTools }: Pick<ReviewRecord, 'results' | 'failedTools'>): string {
  const notApplicable = results.filter(result => result.status === 'not-applicable').length
  const said = [notApplicable > 0 ? `${notApplicable} not applicable` : '', failedTools.length > 0 ? `${plural(failedTools.length, 'tool')} failed to run` : '']

  return said.filter(part => part !== '').join(SEPARATOR) || 'no rule applied'
}

/** The chips, the split bar, the counts, the scope and age, and the buttons that ask the lead for a review or a gate. */
function verdictCard(elements: Elements, { checkout }: Block, columns: number, actions: ReviewActions) {
  const { Box, Text, Button } = elements
  const { review, gate } = checkout.records
  const count = (status: ResultStatus) => review?.results.filter(result => result.status === status).length ?? 0
  const [pass = 0, fail = 0, manual = 0, unchecked = 0] = (['pass', 'fail', 'manual', 'not-checked'] as const).map(count)
  const counts = [`${pass} pass`, `${fail} fail`, `${manual} manual`, `${unchecked} not checked`].filter((_, index) => [pass, fail, manual, unchecked][index] !== 0)
  const total = pass + fail + manual + unchecked
  const inner = innerColumns(columns)
  const tally = ` ${pass}/${total}`
  const reviewedAgo = ago(review?.at ?? '')
  const about = review === null ? [`${gate?.kind ?? 'code'} gate${gate?.issue ? ` for ${gate.issue}` : ''}`, ago(gate?.at ?? '')] : [review.scope, reviewedAgo === '' ? '' : `reviewed ${reviewedAgo}`]
  const target = { branch: checkout.branch, worktree: checkout.path }

  return card(
    elements,
    { id: `verdict-${checkout.path}`, tone: reviewSummary(checkout.records)?.tone ?? 'warning', isFocused: false },
    <Box flexDirection="column">
      <Box flexWrap="wrap" columnGap={1}>
        {review !== null && chip(elements, `REVIEW ${VERDICTS[review.verdict].word}`, VERDICTS[review.verdict].tone)}
        {gate !== null && chip(elements, `GATE ${gate.state.toUpperCase()}`, GATE_TONES[gate.state])}
      </Box>
      {review !== null && (
        <Box key={`bar-${checkout.path}`} marginTop={1}>
          {splitBar(elements, { ok: pass, error: fail, warning: manual + unchecked }, Math.min(32, inner - tally.length))}
          <Text dimColor>{total === 0 ? '' : tally}</Text>
        </Box>
      )}
      <Text dimColor>{fit(review === null ? 'no review yet' : review.verdict === 'empty' ? 'no rule or tool reported anything' : counts.length > 0 ? counts.join(SEPARATOR) : nothingOpen(review), inner)}</Text>
      <Text dimColor>{fit(about.filter(part => part !== '').join(SEPARATOR), inner)}</Text>
      <Box flexWrap="wrap" columnGap={1} marginTop={1}>
        <Button key={`run-${checkout.path}`} label={review === null ? 'Run review' : 'Run again'} variant="primary" onPress={() => actions.tell({ kind: review === null ? 'first-review' : 'run-review', ...target })} />
        {(gate === null || !isOpenGate(gate.state)) && <Button key={`gate-${checkout.path}`} label="Open gate" onPress={() => actions.tell({ kind: 'open-gate', ...target })} />}
      </Box>
    </Box>,
  )
}

/** One reviewed checkout: its name with the issue of its gate and a stale mark, its verdict, its findings and gate rows with the open one whole, and a count of the rules that passed. */
function reviewBlock(elements: Elements, block: Block, view: ReviewView, actions: ReviewActions) {
  const { Box, Text } = elements
  const { checkout, findings, rows, leftOut } = block
  const { review, gate } = checkout.records
  const passed = review?.results.filter(result => result.status === 'pass').length ?? 0
  const isStale = review?.freshness === 'stale' || gate?.freshness === 'stale'

  return (
    <Box key={`review-${checkout.path}`} flexDirection="column" marginBottom={1}>
      <Box justifyContent="space-between" columnGap={1}>
        <Text wrap="truncate-end">
          {gate?.issue ? <Text color="claude" bold>{`${fit(gate.issue, 12)} `}</Text> : null}
          <Text bold>{fit(nameOf(checkout), view.columns)}</Text>
        </Text>
        {isStale && <Box flexShrink={0}>{chip(elements, 'STALE', 'warning')}</Box>}
      </Box>
      {verdictCard(elements, block, view.columns, actions)}
      {findings.length > 0 && sectionRule(elements, `FINDINGS · ${findings.length}`, view.columns)}
      {findings.map(finding => (finding.key === view.open ? openFinding(elements, block, finding, view, actions) : foldedFinding(elements, finding, innerColumns(view.columns), actions)))}
      {rows.length > 0 && sectionRule(elements, `GATE · ${rows.length}`, view.columns)}
      {rows.map(row => (row.key === view.open ? openRow(elements, row, view, actions) : foldedRow(elements, row, view, actions)))}
      {leftOut > 0 && <Text dimColor>{`${leftOut} more not shown, ${LIMITS.rows} are drawn in all`}</Text>}
      {passed > 0 && <Text dimColor>{`${plural(passed, 'rule')} passed`}</Text>}
    </Box>
  )
}

/** The Review tab: per reviewed checkout a verdict card, its open findings and gate rows as cards of which one is open whole, and the branches nobody reviewed on one line. */
export function drawReview(elements: Elements, view: ReviewView, actions: ReviewActions) {
  const { Box, Text } = elements
  const { blocks, hidden, unreviewed } = view.plan
  const names = unreviewed.slice(0, LIMITS.names).map(name => fit(name, 40))
  const more = unreviewed.length - names.length

  if (blocks.length === 0) return <Text dimColor>{EMPTY}</Text>

  return (
    <Box flexDirection="column">
      {view.unread !== null && <Text color="warning">{fit(`Needs you could not be read: ${view.unread}`, view.columns * 2)}</Text>}
      {blocks.map(block => reviewBlock(elements, block, view, actions))}
      {hidden > 0 && <Text dimColor>{`${hidden} more ${hidden === 1 ? 'branch' : 'branches'} with a review not shown`}</Text>}
      {names.length > 0 && <Text dimColor>{`Not reviewed: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`}</Text>}
    </Box>
  )
}
