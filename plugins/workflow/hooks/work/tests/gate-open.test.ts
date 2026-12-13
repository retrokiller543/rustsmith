import { expect, test } from 'claude-code/testing'

import { findingsOf, openLedger } from '../gate/open'
import type { ReviewResult } from '../records'
import { finding } from './gate-kit'

const result = (overrides: Partial<ReviewResult>): ReviewResult => ({
  id: 'GENERAL-1',
  by: 'reviewer',
  status: 'fail',
  file: null,
  line: null,
  summary: '',
  text: '',
  fix: '',
  isFixLong: false,
  ...overrides,
})

test('a review keeps every result that neither passed nor does not apply, in order', () => {
  const results = [
    result({ id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error discarded' }),
    result({ id: 'GENERAL-13', status: 'pass' }),
    result({ id: 'GENERAL-14', status: 'not-applicable' }),
    result({ id: 'GENERAL-18', status: 'manual', file: 'src/tz.rs', text: 'retry untested' }),
    result({ id: 'P5', status: 'not-checked', text: 'reviewer not installed' }),
  ]

  const findings = findingsOf(results)

  expect(findings).toEqual([
    { rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, status: 'fail', text: 'error discarded' },
    { rule: 'GENERAL-18', file: 'src/tz.rs', line: null, status: 'manual', text: 'retry untested' },
    { rule: 'P5', file: null, line: null, status: 'not-checked', text: 'reviewer not installed' },
  ])
})

test('a code ledger opens one row per finding, numbered in order', () => {
  const findings = findingsOf([
    result({ id: 'GENERAL-2', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error discarded' }),
    result({ id: 'GENERAL-13', status: 'pass' }),
    result({ id: 'GENERAL-14', status: 'not-applicable' }),
    result({ id: 'GENERAL-18', status: 'manual', file: 'src/tz.rs', text: 'retry untested' }),
    result({ id: 'P5', status: 'not-checked', text: 'reviewer not installed' }),
  ])

  const ledger = openLedger('code', '#42', findings)

  expect(ledger).toEqual({
    kind: 'code',
    issue: '#42',
    state: 'ledger',
    rows: [
      {
        id: 'F1',
        rule: 'GENERAL-2',
        file: 'src/tz.rs',
        line: 88,
        status: 'fail',
        finding: 'GENERAL-2 src/tz.rs:88 error discarded',
        disposition: 'open',
        reason: '',
        verification: null,
      },
      {
        id: 'F2',
        rule: 'GENERAL-18',
        file: 'src/tz.rs',
        line: null,
        status: 'manual',
        finding: 'GENERAL-18 src/tz.rs retry untested',
        disposition: 'needs-decision',
        reason: '',
        verification: null,
      },
      {
        id: 'F3',
        rule: 'P5',
        file: null,
        line: null,
        status: 'not-checked',
        finding: 'P5 reviewer not installed',
        disposition: 'needs-decision',
        reason: '',
        verification: null,
      },
    ],
  })
})

test('a plan ledger opens a failed finding that has no rule', () => {
  const findings = [finding({ status: 'fail', text: 'T3 has no done-when' })]

  const ledger = openLedger('plan', null, findings)

  expect(ledger.rows).toEqual([
    {
      id: 'F1',
      rule: null,
      file: null,
      line: null,
      status: 'fail',
      finding: 'T3 has no done-when',
      disposition: 'open',
      reason: '',
      verification: null,
    },
  ])
  expect(ledger.issue).toBeNull()
})

test('a ledger with no findings opens with no rows, still open', () => {
  const ledger = openLedger('code', null, [])

  expect(ledger).toEqual({ kind: 'code', issue: null, state: 'ledger', rows: [] })
})
