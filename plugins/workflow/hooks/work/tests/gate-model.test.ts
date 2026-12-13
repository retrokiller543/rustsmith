import { expect, test } from 'claude-code/testing'

import { findingText, newRow, rowText } from '../gate/model'
import { parseGate, parseReview } from '../records'
import { finding, row } from './gate-kit'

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

test('a row as Markdown has the location its finding opens with as code, and any other finding as it stands', () => {
  const located = { id: 'F2', rule: 'GENERAL-2', file: 'src/__init__.py', line: 8 }

  expect(rowText(row({ ...located, finding: 'GENERAL-2 src/__init__.py:8 error lost' }))).toBe('F2 GENERAL-2 `src/__init__.py:8` error lost')
  expect(rowText(row({ ...located, rule: null, line: null, finding: 'src/__init__.py error lost' }))).toBe('F2 `src/__init__.py` error lost')
  expect(rowText(row({ ...located, finding: 'error in `src/__init__.py:8`' }))).toBe('F2 error in `src/__init__.py:8`')
  expect(rowText(row({ id: 'F3', finding: 'error lost' }))).toBe('F3 error lost')
})
