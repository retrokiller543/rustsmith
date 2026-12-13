import { expect, test } from 'claude-code/testing'

import { fixFor } from '../findings/model'
import { findingText, newRow } from '../gate/model'
import { parseGate, parseReview } from '../records'
import { finding } from './gate-kit'

test('a finding reads as its rule, location and text, with empty parts left out', () => {
  expect(findingText(finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, text: 'error discarded' }))).toBe(
    'GENERAL-2 src/tz.rs:88 error discarded',
  )
  expect(findingText(finding({ rule: 'P5', text: 'reviewer not installed' }))).toBe('P5 reviewer not installed')
  expect(findingText(finding({ rule: 'GENERAL-18', file: 'src/tz.rs' }))).toBe('GENERAL-18 src/tz.rs')
  expect(findingText(finding({ text: 'T3 has no done-when' }))).toBe('T3 has no done-when')
})

test('a failed code finding opens as a row to fix', () => {
  const row = newRow('F1', finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, text: 'error discarded' }))

  expect(row).toEqual({
    id: 'F1',
    rule: 'GENERAL-2',
    file: 'src/tz.rs',
    line: 88,
    status: 'fail',
    finding: 'GENERAL-2 src/tz.rs:88 error discarded',
    disposition: 'open',
    reason: '',
    verification: null,
  })
})

test('a failed plan finding opens as an open row too', () => {
  const row = newRow('F1', finding({ text: 'T3 has no done-when' }))

  expect(row.disposition).toBe('open')
})

test('a manual or unchecked finding opens as a row that needs a decision', () => {
  expect(newRow('F2', finding({ status: 'manual', rule: 'GENERAL-18', file: 'src/tz.rs', text: 'retry untested' })).disposition).toBe(
    'needs-decision',
  )
  expect(newRow('F3', finding({ status: 'not-checked', rule: 'P5', text: 'reviewer not installed' })).disposition).toBe(
    'needs-decision',
  )
})

test('a gate the skill wrote still reads', () => {
  const gate = parseGate({ version: 1, state: 'ledger', rows: [{ id: 'F1', finding: 'x', disposition: 'fixed', verification: null }] })

  expect(gate?.rows[0]).toEqual({
    id: 'F1',
    rule: null,
    file: null,
    line: null,
    status: null,
    finding: 'x',
    disposition: 'fixed',
    reason: '',
    verification: null,
  })
})

test('a row with a disposition or verification no skill writes reads as waiting on the person, unverified', () => {
  const gate = parseGate({
    version: 1,
    state: 'ledger',
    rows: [{ id: 'F1', status: 'passed', finding: 'x', disposition: 'needs decision', verification: 'done' }],
  })

  expect(gate?.rows[0]).toMatchObject({ id: 'F1', status: null, disposition: 'needs-decision', verification: null })
})

test('a row left open and a result that does not apply read back as written', () => {
  const gate = parseGate({
    version: 1,
    state: 'ledger',
    rows: [{ id: 'F1', status: 'fail', finding: 'x', disposition: 'open', verification: null }],
  })
  const review = parseReview({
    version: 1,
    verdict: 'clear',
    results: [{ id: 'GENERAL-2', by: 'rules', status: 'not-applicable', file: null, line: null, summary: '', text: '' }],
  })

  expect(gate?.rows[0]).toMatchObject({ id: 'F1', status: 'fail', disposition: 'open' })
  expect(review?.results[0]).toMatchObject({ id: 'GENERAL-2', status: 'not-applicable' })
})

const found = (id: string, file: string, text: string, fix: string) => ({ id, by: 'r', status: 'fail' as const, file, line: 1, summary: '', text, fix, isFixLong: false })
const FIRST = found('GENERAL-2', 'src/a.rs', 'flush dropped', '@@ -1 +1 @@\n-a\n+b')
const SECOND = found('GENERAL-2', 'src/a.rs', 'open dropped', '@@ -9 +9 @@\n-c\n+d')
const FLUSH_ROW = { rule: 'GENERAL-2', file: 'src/a.rs', finding: 'GENERAL-2 src/a.rs:1 flush dropped' }

test('a gate row takes the fix of the finding with its text, whichever order the findings come in', () => {
  expect(fixFor(FLUSH_ROW, [FIRST, SECOND])).toBe(FIRST.fix)
  expect(fixFor(FLUSH_ROW, [SECOND, FIRST])).toBe(FIRST.fix)
})

test('a gate row whose text no finding has takes a fix only from the only finding of its rule and file', () => {
  const moved = { ...FLUSH_ROW, finding: 'GENERAL-2 src/a.rs:1 reworded' }

  expect(fixFor(moved, [FIRST])).toBe(FIRST.fix)
  expect(fixFor(moved, [FIRST, SECOND])).toBe('')
  expect(fixFor(moved, [SECOND, FIRST])).toBe('')
})

test('a gate row has no fix from another file, from no rule, or from two findings with its text', () => {
  expect(fixFor({ ...FLUSH_ROW, file: 'src/c.rs' }, [FIRST])).toBe('')
  expect(fixFor({ ...FLUSH_ROW, rule: null }, [FIRST])).toBe('')
  expect(fixFor(FLUSH_ROW, [FIRST, { ...FIRST, fix: 'other' }])).toBe('')
})
