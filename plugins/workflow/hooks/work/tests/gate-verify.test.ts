import { expect, test } from 'claude-code/testing'

import { closeLedger } from '../gate/decide'
import { verify } from '../gate/verify'
import { finding, ledger, row } from './gate-kit'

test('verify resolves rows whose rule passes and reopens rows whose rule still fails', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'fixed', finding: 'GENERAL-2 src/tz.rs:88' }),
    row({ id: 'F2', rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual', disposition: 'deferred', reason: 'tracked in #50', finding: 'GENERAL-18 src/tz.rs retry untested' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-18', file: 'src/tz.rs', status: 'manual', text: 'retry untested' })], ['GENERAL-2'], [])

  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return

  expect(result.ledger.state).toBe('verifying')
  expect(result.ledger.rows).toHaveLength(2)
  expect(result.ledger.rows[0]).toMatchObject({ id: 'F1', verification: 'resolved' })
  expect(result.ledger.rows[1]).toMatchObject({ id: 'F2', verification: null })
})

test('verify marks a row not-addressed when its rule still fails on the same line', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'fixed' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 88 })], [], [])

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
    disposition: 'open',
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

const MOVED_ABOVE = new Map([['src/tz.rs', [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 10, oldPath: 'src/tz.rs' }]]])

test('verify keeps a row whose finding moved with its code and updates its line', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'open' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 98, text: 'reworded' })], [], [], MOVED_ABOVE)

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', line: 98, disposition: 'open', verification: 'not-addressed' }] } })
  if (result.ok) expect(result.ledger.rows).toHaveLength(1)
})

test('verify resolves a row and opens a new one when the rule fails at another place', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'open' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 200 })], [], [])

  expect(result).toMatchObject({ ok: true })
  if (!result.ok) return

  expect(result.ledger.rows[0]).toMatchObject({ id: 'F1', disposition: 'fixed', verification: 'resolved' })
  expect(result.ledger.rows[1]).toMatchObject({ id: 'F2', line: 200, disposition: 'open', verification: null })
})

test('an open row found resolved becomes fixed, or incorporated on a plan gate', () => {
  const code = verify(ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', disposition: 'open' })]), [], ['GENERAL-2'], [])
  const plan = verify(ledger('fixing', [row({ id: 'F1', disposition: 'open' })], 'plan'), [], [], [{ row: 'F1', verification: 'resolved' }])

  expect(code).toMatchObject({ ok: true, ledger: { rows: [{ disposition: 'fixed', verification: 'resolved' }] } })
  expect(plan).toMatchObject({ ok: true, ledger: { rows: [{ disposition: 'incorporated', verification: 'resolved' }] } })
})

test('an old row that starts as fixed verifies and closes', () => {
  const verified = verify(ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', disposition: 'fixed' })]), [], ['GENERAL-2'], [])

  expect(verified).toMatchObject({ ok: true })
  if (verified.ok) expect(closeLedger(verified.ledger)).toMatchObject({ ok: true, ledger: { state: 'pass' } })
})

test('a failing finding reported one line off keeps the row open and adds no row', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, disposition: 'open' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 89 })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', line: 89, disposition: 'open', verification: 'not-addressed' }] } })
  if (result.ok) expect(result.ledger.rows).toHaveLength(1)
})

const ABOVE_BY_TEN = new Map([['a.rs', [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 10, oldPath: 'a.rs' }]]])
const RENAMED = new Map([['b.rs', [{ oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, oldPath: 'a.rs' }]]])

/** The ledger of a verify that succeeded, put back into `fixing` as `fixing` does. */
function again(step: ReturnType<typeof verify>) {
  if (!step.ok) throw new Error(step.reason)

  return { ...step.ledger, state: 'fixing' as const }
}

test('a deferred row follows its code, so a second verify finds it where the first left it', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'deferred', reason: 'later', finding: 'GENERAL-2 a.rs:5 leak' }),
    row({ id: 'F2', rule: 'GENERAL-3', file: 'a.rs', line: 7, disposition: 'deferred', reason: 'later', finding: 'GENERAL-3 a.rs:7 other' }),
  ])
  const first = verify(before, [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 15, text: 'leak' })], ['GENERAL-3'], [], ABOVE_BY_TEN)

  expect(first).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', line: 15 }, { id: 'F2', line: 17 }] } })

  const second = verify(again(first), [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 15, text: 'reworded' })], ['GENERAL-3'], [], new Map())

  expect(second).toMatchObject({ ok: true })
  if (second.ok) expect(second.ledger.rows).toHaveLength(2)
})

test('a row follows its file through a rename, so a second verify still finds it', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open', finding: 'GENERAL-2 a.rs:5 leak' })])
  const first = verify(before, [finding({ rule: 'GENERAL-2', file: 'b.rs', line: 5, text: 'leak' })], [], [], RENAMED)

  expect(first).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', file: 'b.rs', verification: 'not-addressed' }] } })

  const second = verify(again(first), [finding({ rule: 'GENERAL-2', file: 'b.rs', line: 5, text: 'leak' })], [], [], new Map())

  expect(second).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', file: 'b.rs', disposition: 'open', verification: 'not-addressed' }] } })
  if (second.ok) expect(second.ledger.rows).toHaveLength(1)
})

test('an unmatched row takes the place its code moved to, through a rename too', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'deferred', reason: 'x' })])
  const moved = new Map([['b.rs', [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 3, oldPath: 'a.rs' }]]])

  expect(verify(before, [], ['GENERAL-2'], [], moved)).toMatchObject({ ok: true, ledger: { rows: [{ file: 'b.rs', line: 8 }] } })
})

test('a not-checked finding without a line keeps every row of its rule not-addressed and opens none', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open' }),
    row({ id: 'F2', rule: 'GENERAL-2', file: 'a.rs', line: 50, disposition: 'open' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'a.rs', status: 'not-checked' })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ verification: 'not-addressed' }, { verification: 'not-addressed' }] } })
  if (result.ok) expect(result.ledger.rows).toHaveLength(2)
})

test('a failing finding without a line covers every row of its rule and file, and a not-checked one without a file covers every file', () => {
  const rows = [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open' }), row({ id: 'F2', rule: 'GENERAL-2', file: 'b.rs', line: 9, disposition: 'open' })]

  expect(verify(ledger('fixing', rows), [finding({ rule: 'GENERAL-2', file: 'a.rs' })], [], [])).toMatchObject({
    ok: true,
    ledger: { rows: [{ verification: 'not-addressed' }, { verification: 'resolved' }] },
  })
  expect(verify(ledger('fixing', rows), [finding({ rule: 'GENERAL-2', status: 'not-checked' })], [], [])).toMatchObject({
    ok: true,
    ledger: { rows: [{ verification: 'not-addressed' }, { verification: 'not-addressed' }] },
  })
})

test('a row without a line stays not-addressed while a failing finding of its rule and file is left', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', disposition: 'open' })])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 3 }), finding({ rule: 'GENERAL-2', file: 'a.rs', line: 9 })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', verification: 'not-addressed' }, { id: 'F2', line: 9 }] } })
  if (result.ok) expect(result.ledger.rows).toHaveLength(2)
})

test('with the movement unknown a row stays not-addressed while its rule fails in its file, and a finding with a line of its own opens a row', () => {
  const before = ledger('fixing', [
    row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open' }),
    row({ id: 'F2', rule: 'GENERAL-3', file: 'a.rs', line: 7, disposition: 'open' }),
  ])

  const result = verify(before, [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 40 }), finding({ rule: 'GENERAL-9', file: 'a.rs', line: 1 })], ['GENERAL-3'], [], null)

  expect(result).toMatchObject({
    ok: true,
    ledger: { rows: [{ id: 'F1', line: null, verification: 'not-addressed' }, { id: 'F2', disposition: 'fixed', verification: 'resolved' }, { id: 'F3', rule: 'GENERAL-2', line: 40 }, { id: 'F4', rule: 'GENERAL-9' }] },
  })
  if (result.ok) expect(result.ledger.rows).toHaveLength(4)
})

const DEFERRED = row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'deferred', reason: 'later', finding: 'GENERAL-2 a.rs:5 leak' })

test('a row put aside is not what a not-checked finding without a file stands for', () => {
  const result = verify(ledger('fixing', [DEFERRED]), [finding({ rule: 'GENERAL-2', status: 'not-checked', text: 'reviewer missing' })], [], [])

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', disposition: 'deferred' }, { id: 'F2', disposition: 'needs-decision' }] } })
})

test('a row put aside absorbs one finding, and another failing one opens a row, with the movement known or not', () => {
  const lineless = row({ ...DEFERRED, line: null })
  const two = [finding({ rule: 'GENERAL-2', file: 'a.rs', text: 'leak' }), finding({ rule: 'GENERAL-2', file: 'a.rs', text: 'new problem' })]

  for (const hunks of [new Map(), null]) {
    const result = verify(ledger('fixing', [lineless]), two, [], [], hunks)

    expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', finding: 'GENERAL-2 a.rs new problem' }] } })
  }

  expect(verify(ledger('fixing', [DEFERRED]), [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 200, text: 'new' })], [], [], null)).toMatchObject({
    ok: true,
    ledger: { rows: [{ id: 'F1', line: null, disposition: 'deferred' }, { id: 'F2', line: 200 }] },
  })
})

test('a row put aside is not what a failing finding without a line stands for, whatever its text', () => {
  const lineless = [finding({ rule: 'GENERAL-2', file: 'a.rs', text: 'new problem' })]
  const notChecked = [finding({ rule: 'GENERAL-2', file: 'a.rs', status: 'not-checked', text: 'new problem' })]
  const far = [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 200, text: 'new problem' })]
  const old = row({ ...DEFERRED, finding: 'GENERAL-2 a.rs old problem', line: null })

  for (const [before, findings] of [[DEFERRED, lineless], [DEFERRED, notChecked], [old, far]] as const) {
    const result = verify(ledger('fixing', [before]), findings, [], [], new Map())

    expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', disposition: 'deferred' }, { id: 'F2', rule: 'GENERAL-2', file: 'a.rs' }] } })
    if (result.ok) expect(result.ledger.rows.map(one => one.finding.endsWith('new problem'))).toEqual([false, true])
  }
})

test('a manual line with a question is not consumed by a row opened from a not-checked finding', () => {
  const opened = row({ id: 'F1', rule: 'GENERAL-18', file: 'a.rs', status: 'not-checked', disposition: 'fixed', finding: 'GENERAL-18 a.rs reviewer missing' })
  const result = verify(ledger('fixing', [opened]), [finding({ rule: 'GENERAL-18', file: 'a.rs', line: 40, status: 'manual', text: 'is the retry tested' })], [], [], new Map())

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1' }, { id: 'F2', line: 40, status: 'manual', finding: 'GENERAL-18 a.rs:40 is the retry tested' }] } })
})

test('with the movement unknown a resolved manual row does not consume a different manual question', () => {
  const settled = row({ id: 'F1', rule: 'GENERAL-18', file: 'a.rs', line: 5, status: 'manual', disposition: 'fixed', verification: 'resolved', finding: 'GENERAL-18 a.rs:5 untested' })
  const result = verify(ledger('fixing', [settled]), [finding({ rule: 'GENERAL-18', file: 'a.rs', line: 200, status: 'manual', text: 'other question' })], [], [], null)

  expect(result).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', verification: 'resolved' }, { id: 'F2', line: 200, finding: 'GENERAL-18 a.rs:200 other question' }] } })
})

test('a manual line that comes again is the row it settled, however often it is verified', () => {
  const manual = row({ id: 'F1', rule: 'GENERAL-18', file: 'a.rs', line: 5, status: 'manual', disposition: 'fixed', finding: 'GENERAL-18 a.rs:5 untested' })
  const line = finding({ rule: 'GENERAL-18', file: 'a.rs', line: 5, status: 'manual', text: 'untested' })
  const first = verify(ledger('fixing', [manual]), [line], [], [], new Map())
  const second = verify(again(first), [line], [], [], new Map())

  expect(second).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', verification: 'resolved', line: 5 }] } })
  if (second.ok) expect(second.ledger.rows).toHaveLength(1)

  expect(verify(ledger('fixing', [{ ...manual, verification: 'resolved' }]), [finding({ rule: 'GENERAL-18', file: 'a.rs', line: 5, text: 'untested' })], [], [], new Map())).toMatchObject({
    ledger: { rows: [{ id: 'F1' }, { id: 'F2' }] },
  })
})

test('a blind verify followed by a normal one finds the row where the finding was', () => {
  const before = ledger('fixing', [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open', finding: 'GENERAL-2 a.rs:5 leak' })])
  const blind = verify(before, [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 15, text: 'leak' })], [], [], null)

  expect(blind).toMatchObject({ ok: true, ledger: { rows: [{ line: 15, verification: 'not-addressed' }] } })

  const normal = verify(again(blind), [finding({ rule: 'GENERAL-2', file: 'a.rs', line: 15, text: 'reworded' })], [], [], new Map())

  expect(normal).toMatchObject({ ok: true, ledger: { rows: [{ id: 'F1', disposition: 'open', verification: 'not-addressed' }] } })
  if (normal.ok) expect(normal.ledger.rows).toHaveLength(1)
})

test('with the movement unknown a not-checked finding without a file keeps every row of its rule not-addressed, and a row with no finding to take its place loses its line', () => {
  const rows = [row({ id: 'F1', rule: 'GENERAL-2', file: 'a.rs', line: 5, disposition: 'open' }), row({ id: 'F2', rule: 'GENERAL-2', file: 'b.rs', line: 9, disposition: 'open' })]

  expect(verify(ledger('fixing', rows), [finding({ rule: 'GENERAL-2', status: 'not-checked' })], [], [], null)).toMatchObject({
    ok: true,
    ledger: { rows: [{ verification: 'not-addressed', line: null }, { verification: 'not-addressed', line: null }] },
  })
})
