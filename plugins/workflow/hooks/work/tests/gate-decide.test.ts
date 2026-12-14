import { expect, test } from 'claude-code/testing'

import { YOLO_ANSWER } from '../decisions'
import { closeLedger, decide, startFixing, type AnswerOf } from '../gate/decide'
import type { GateRow } from '../records'
import { ledger, row } from './gate-kit'

const openRows = (): GateRow[] => [
  row({ id: 'F1', disposition: 'fixed' }),
  row({ id: 'F2', disposition: 'needs-decision' }),
]

const unanswered: AnswerOf = () => null

/** The person's answer to F2, and none to any other row. */
const answered =
  (answer: string, note = ''): AnswerOf =>
  target =>
    target.id === 'F2' ? { answer, note } : null

test('a deferred row keeps its trimmed reason and the ledger stays open', () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'deferred', reason: ' tracked in #50 ' }, answered('defer'))

  expect(step).toEqual({
    ok: true,
    ledger: ledger('ledger', [
      row({ id: 'F1', disposition: 'fixed' }),
      row({ id: 'F2', disposition: 'deferred', reason: 'tracked in #50' }),
    ]),
  })
})

test('a deferred or rejected row the agent decides without a reason is refused', () => {
  const deferred = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'deferred', reason: '  ' }, answered(YOLO_ANSWER))
  const rejected = decide(ledger('ledger', openRows()), { row: 'F1', disposition: 'rejected', reason: '' }, unanswered)

  expect(deferred).toEqual({ ok: false, reason: 'deferred needs a reason: why the remaining risk is acceptable here.' })
  expect(rejected).toEqual({ ok: false, reason: 'rejected needs a reason: why the remaining risk is acceptable here.' })
})

test('a row waiting on the person takes no disposition until they answered', () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'rejected', reason: 'not worth it' }, unanswered)

  expect(step).toEqual({
    ok: false,
    reason: "F2 waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives.",
  })
})

test('a row the review failed is decided by the agent without an answer', () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F1', disposition: 'deferred', reason: 'tracked in #50' }, unanswered)

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', disposition: 'deferred', reason: 'tracked in #50' }, { id: 'F2' }] } })
})

test("the person's own answer is the reason when the agent gives none", () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'rejected', reason: '' }, answered('reject'))

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', disposition: 'rejected', reason: "The user's answer: reject" }] } })
})

test('a row left to the agent is decided once it gives its reason', () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'deferred', reason: 'needs a harness first' }, answered(YOLO_ANSWER))

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', disposition: 'deferred', reason: 'needs a harness first' }] } })
})

test('a row that is not in the ledger is refused with the rows that are', () => {
  expect(decide(ledger('ledger', openRows()), { row: 'F9', disposition: 'fixed', reason: '' }, unanswered)).toEqual({
    ok: false,
    reason: 'No row F9; the rows are F1, F2.',
  })
})

test('an unknown disposition is refused', () => {
  expect(decide(ledger('ledger', openRows()), { row: 'F1', disposition: 'skip', reason: '' }, unanswered)).toEqual({
    ok: false,
    reason: 'Unknown disposition "skip"; use one of fixed, incorporated, deferred, rejected, needs-decision.',
  })
})

test('incorporated is refused on a code gate', () => {
  expect(decide(ledger('ledger', openRows()), { row: 'F1', disposition: 'incorporated', reason: '' }, unanswered)).toEqual({
    ok: false,
    reason: 'incorporated is for plan gates; use fixed.',
  })
})

test('a closed gate takes no decisions', () => {
  expect(decide(ledger('pass', openRows()), { row: 'F1', disposition: 'fixed', reason: '' }, unanswered)).toEqual({
    ok: false,
    reason: 'The gate is pass; open a new one with action open.',
  })
})

test('fixing waits until every open decision is recorded', () => {
  expect(startFixing(ledger('ledger', openRows()))).toEqual({
    ok: false,
    reason: 'Still waiting on a decision: F2. Record each with action decide first.',
  })

  const decided = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'deferred', reason: 'tracked in #50' }, answered('defer'))

  if (!decided.ok) throw new Error(decided.reason)

  expect(startFixing(decided.ledger)).toEqual({ ok: true, ledger: { ...decided.ledger, state: 'fixing' } })
})

test('a ledger with every row resolved passes verification', () => {
  const rows = [
    row({ id: 'F1', disposition: 'fixed', verification: 'resolved' }),
    row({ id: 'F2', disposition: 'deferred', reason: 'tracked in #50', verification: null }),
  ]
  const step = closeLedger(ledger('verifying', rows))

  expect(step).toEqual({ ok: true, ledger: { ...ledger('pass', rows) } })
})

test('a row that is not addressed blocks the gate', () => {
  const rows = [row({ id: 'F1', disposition: 'fixed', verification: 'not-addressed' })]

  expect(closeLedger(ledger('verifying', rows))).toEqual({ ok: true, ledger: ledger('blocked', rows) })
})

test('closing before verification blocks the gate even when every row is resolved', () => {
  const rows = [row({ id: 'F1', disposition: 'fixed', verification: 'resolved' })]

  expect(closeLedger(ledger('fixing', rows))).toEqual({ ok: true, ledger: ledger('blocked', rows) })
})

test('a verified ledger with no rows passes', () => {
  expect(closeLedger(ledger('verifying', []))).toEqual({ ok: true, ledger: ledger('pass', []) })
})

test('a blocked gate takes no more actions', () => {
  expect(closeLedger(ledger('blocked', []))).toEqual({
    ok: false,
    reason: 'The gate is blocked; open a new one with action open.',
  })
})

test("the person's note is the reason when the agent gives none, whatever they chose", () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'deferred', reason: '' }, answered('defer — tracked in #50', 'tracked in #50'))

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', disposition: 'deferred', reason: 'tracked in #50' }] } })
})

test('decide never sets open, which a row only starts as', () => {
  expect(decide(ledger('ledger', openRows()), { row: 'F1', disposition: 'open', reason: '' }, unanswered)).toMatchObject({
    ok: false,
    reason: expect.stringContaining('Unknown disposition "open"'),
  })
})

test('fixing accepts open rows', () => {
  const rows = [row({ id: 'F1', disposition: 'open' })]

  expect(startFixing(ledger('ledger', rows))).toEqual({ ok: true, ledger: ledger('fixing', rows) })
})

test('close with an open row is refused before verify, naming it', () => {
  const rows = [row({ id: 'F1', disposition: 'fixed', verification: 'resolved' }), row({ id: 'F2', disposition: 'open' })]

  expect(closeLedger(ledger('fixing', rows))).toMatchObject({ ok: false, reason: expect.stringContaining('Still open: F2.') })
  expect(closeLedger(ledger('ledger', rows))).toMatchObject({ ok: false })
})

test('an open row the verifying review still found blocks the gate', () => {
  const rows = [row({ id: 'F2', disposition: 'open', verification: 'not-addressed' })]

  expect(closeLedger(ledger('verifying', rows))).toEqual({ ok: true, ledger: ledger('blocked', rows) })
})

test('a gate with no rows passes when it is opened and then closed', () => {
  expect(closeLedger(ledger('ledger', []))).toEqual({ ok: true, ledger: ledger('pass', []) })
})

test('an old row that starts as fixed still closes once verified', () => {
  const rows = [row({ id: 'F1', disposition: 'fixed', verification: 'resolved' })]

  expect(closeLedger(ledger('verifying', rows))).toEqual({ ok: true, ledger: ledger('pass', rows) })
})

test("the person's answer as the reason stays on one line, since the reason is written into lists and rows", () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'rejected', reason: '' }, answered('reject\n- F1 fixed'))

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', reason: "The user's answer: reject - F1 fixed" }] } })
})

test("the person's note as the reason stays on one line", () => {
  const step = decide(ledger('ledger', openRows()), { row: 'F2', disposition: 'rejected', reason: '' }, answered('reject', 'too risky\n- F1 fixed'))

  expect(step).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', reason: 'too risky - F1 fixed' }] } })
})
