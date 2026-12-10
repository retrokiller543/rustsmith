import { expect, test } from 'claude-code/testing'

import { verify } from '../gate/verify'
import { finding, ledger, row } from './gate-kit'

test('verify resolves rows whose rule passes and reopens rows whose rule still fails', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'fixed', finding: 'GENERAL-2 src/tz.rs:88' }),
    row({ id: 'F2', rule: 'GENERAL-18', file: 'src/tz.rs', disposition: 'deferred', reason: 'tracked in #50' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual' })], ['GENERAL-2'], [])

  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return

  expect(result.ledger.state).toBe('verifying')
  expect(result.ledger.rows).toHaveLength(2)
  expect(result.ledger.rows[0]).toMatchObject({ id: 'F1', verification: 'resolved' })
  expect(result.ledger.rows[1]).toMatchObject({ id: 'F2', verification: null })
})

test('verify marks a row not-addressed when its rule still fails on its file, whatever the line', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 90 })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', verification: 'not-addressed' }] } })
})

test('verify opens a new row for a failing finding without a matching row', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'GENERAL-7', file: 'src/io.rs', line: 3, text: 'leak' })], ['GENERAL-2'], [])

  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return

  expect(result.ledger.rows[0]).toMatchObject({ id: 'F1', verification: 'resolved' })
  expect(result.ledger.rows[1]).toMatchObject({
    id: 'F2',
    rule: 'GENERAL-7',
    file: 'src/io.rs',
    line: 3,
    finding: 'GENERAL-7 src/io.rs:3 leak',
    disposition: 'fixed',
    verification: null,
  })
})

test('verify numbers a new row past the highest existing row', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' }),
    row({ id: 'F7', rule: 'GENERAL-3', file: 'src/io.rs', disposition: 'fixed' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-9', file: 'src/x.rs', text: 'new' })], ['GENERAL-2', 'GENERAL-3'], [])

  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return

  expect(result.ledger.rows[2]).toMatchObject({ id: 'F8', finding: 'GENERAL-9 src/x.rs new' })
})

test('verify refuses a ledger that is not in fixing or verifying', () => {
  const rows = [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' })]

  expect(verify(ledger('ledger', rows), [], [], [])).toEqual({ ok: false, reason: 'Call fixing before verify.' })
})

test('verify refuses a closed gate', () => {
  const rows = [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' })]

  expect(verify(ledger('pass', rows), [], [], [])).toEqual({ ok: false, reason: 'The gate is pass; open a new one with action open.' })
})

test('verify allows a second verify in verifying and turns an earlier not-addressed into resolved', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' })])

  const first = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs' })], [], [])
  if (!first.ok) throw new Error(first.reason)

  expect(first.ledger.rows[0]).toMatchObject({ verification: 'not-addressed' })

  const second = verify(first.ledger, [], ['GENERAL-2'], [])

  expect(second).toMatchObject({ ok: true, ledger: { state: 'verifying', rows: [{ id: 'F1', verification: 'resolved' }] } })
})

test('verify takes the verdict for a row without a rule', () => {
  const before = ledger('fixing', [row({ id: 'F1', disposition: 'incorporated', finding: 'T3 has no done-when' })], 'plan')

  const result = verify(before, [], [], [{ row: 'F1', verification: 'partially-resolved' }])

  expect(result).toMatchObject({ ok: true, ledger: { state: 'verifying', rows: [{ id: 'F1', verification: 'partially-resolved' }] } })
})

test('verify refuses a verdict for a row with a rule', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' })])

  expect(verify(before, [], [], [{ row: 'F1', verification: 'resolved' }])).toEqual({
    ok: false,
    reason: 'F1 is checked against the review; give verdicts only for rows without a rule.',
  })
})

test('verify refuses a verdict for a row that does not exist', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' })])

  expect(verify(before, [], [], [{ row: 'F9', verification: 'resolved' }])).toEqual({
    ok: false,
    reason: 'No row F9; the rows are F1.',
  })
})

test('verify refuses a verification that is not one of the three', () => {
  const before = ledger('fixing', [row({ id: 'F1', disposition: 'incorporated', finding: 'T3 has no done-when' })], 'plan')

  expect(verify(before, [], [], [{ row: 'F1', verification: 'done' }])).toEqual({
    ok: false,
    reason: 'Unknown verification "done"; use resolved, partially-resolved or not-addressed.',
  })
})

test('a manual line on the verifying review does not keep a row the person decided fixed open', () => {
  const before = ledger('fixing', [row({ id: 'F2', rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual', disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual', text: 'retry untested' })], [], [])

  expect(result).toEqual({ ok: true, ledger: ledger('verifying', [row({ id: 'F2', rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual', disposition: 'fixed', verification: 'resolved' })]) })
})

test('a rule still not checked keeps a row that was not checked open', () => {
  const before = ledger('fixing', [row({ id: 'F3', rule: 'P5', status: 'not-checked', disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'P5', status: 'not-checked', text: 'reviewer not installed' })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F3', verification: 'not-addressed' }] } })
})

test('verify keeps a failing row open when its rule comes back not checked, since nothing shows it was fixed', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', status: 'fail', disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', status: 'not-checked' })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', verification: 'not-addressed' }] } })
})

test('verify refuses a review that reports the rule of an open row nowhere, naming each such rule once', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-7', file: 'src/io.rs', disposition: 'fixed' }),
    row({ id: 'F2', rule: 'GENERAL-2', file: 'src/tz.rs', disposition: 'fixed' }),
    row({ id: 'F3', rule: 'GENERAL-2', file: 'src/io.rs', disposition: 'fixed' }),
    row({ id: 'F4', rule: 'GENERAL-13', file: 'src/tz.rs', disposition: 'fixed' }),
    row({ id: 'F5', rule: 'GENERAL-9', file: 'src/tz.rs', disposition: 'deferred', reason: 'tracked in #50' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-13', file: 'src/x.rs' })], [], [])

  expect(result).toEqual({ ok: false, reason: 'The review does not cover GENERAL-2, GENERAL-7; run the reviewers that own them, then call verify again.' })
})
