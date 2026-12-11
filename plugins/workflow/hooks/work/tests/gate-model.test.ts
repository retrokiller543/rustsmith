import { expect, test } from 'claude-code/testing'

import { findingText, newRow } from '../gate/model'
import { parseGate } from '../records'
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
  const row = newRow('F1', finding({ rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, text: 'error discarded' }), 'code')

  expect(row).toEqual({
    id: 'F1',
    rule: 'GENERAL-2',
    file: 'src/tz.rs',
    line: 88,
    status: 'fail',
    finding: 'GENERAL-2 src/tz.rs:88 error discarded',
    disposition: 'fixed',
    reason: '',
    verification: null,
  })
})

test('a failed plan finding opens as a row incorporated into the plan', () => {
  const row = newRow('F1', finding({ text: 'T3 has no done-when' }), 'plan')

  expect(row.disposition).toBe('incorporated')
})

test('a manual or unchecked finding opens as a row that needs a decision', () => {
  expect(newRow('F2', finding({ status: 'manual', rule: 'GENERAL-18', file: 'src/tz.rs', text: 'retry untested' }), 'code').disposition).toBe(
    'needs-decision',
  )
  expect(newRow('F3', finding({ status: 'not-checked', rule: 'P5', text: 'reviewer not installed' }), 'plan').disposition).toBe(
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
