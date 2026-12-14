import { expect, test } from 'claude-code/testing'

import { ledgerFileName, ledgerSummary, renderLedger } from '../gate/markdown'
import type { GateFile } from '../gate/model'
import type { GateRow } from '../records'
import { row } from './gate-kit'

const gate = (overrides: Partial<GateFile>): GateFile => ({
  version: 2,
  kind: 'code',
  branch: 'feat/42-tz',
  head: 'abc1234def',
  fingerprint: 'fp',
  tree: null,
  at: '2026-12-10T16:55:00.000Z',
  issue: '#42',
  state: 'fixing',
  rows: [],
  ...overrides,
})

const fixedAndDeferred: GateRow[] = [
  row({ id: 'F1', finding: 'GENERAL-2 src/tz.rs:88 a | b', disposition: 'fixed', verification: 'resolved' }),
  row({
    id: 'F2',
    finding: 'GENERAL-18 src/tz.rs retry untested',
    disposition: 'deferred',
    reason: 'tracked in #50',
  }),
]

test('the ledger file is named by the kind of gate', () => {
  expect(ledgerFileName('code')).toBe('review-findings.md')
  expect(ledgerFileName('plan')).toBe('plan-review-findings.md')
})

test('a ledger renders its heading, state, table and counts', () => {
  const text = renderLedger(gate({ rows: fixedAndDeferred }))

  expect(text).toBe(
    '# Review gate: feat/42-tz\n\nState: **fixing** · code · issue #42 · head abc1234 · 2026-12-10T16:55:00.000Z\n\n| ID | Finding | Disposition | Reason | Verification |\n|---|---|---|---|---|\n| F1 | GENERAL-2 src/tz.rs:88 a \\| b | fixed |  | resolved |\n| F2 | GENERAL-18 src/tz.rs retry untested | deferred | tracked in #50 | — |\n\nfixed 1 · deferred 1\n',
  )
})

test('a ledger without a branch or an issue names a detached head and leaves the issue out', () => {
  const text = renderLedger(gate({ branch: null, issue: null, rows: [] }))

  expect(text.split('\n')[0]).toBe('# Review gate: detached HEAD')
  expect(text.split('\n')[2]).toBe('State: **fixing** · code · head abc1234 · 2026-12-10T16:55:00.000Z')
})

test('an issue with a pipe or a backslash is escaped on the state line', () => {
  const text = renderLedger(gate({ issue: String.raw`#42 | \ x`, rows: [] }))

  expect(text.split('\n')[2]).toBe(String.raw`State: **fixing** · code · issue #42 \| \\ x · head abc1234 · 2026-12-10T16:55:00.000Z`)
})

test('a backslash before a pipe is escaped too, so the pipe cannot split the cell', () => {
  const text = renderLedger(gate({ rows: [row({ id: 'F1', finding: String.raw`a \| b`, reason: String.raw`c\ d` })] }))

  expect(text).toContain(String.raw`| F1 | a \\\| b | fixed | c\\ d | — |`)
})

test('a ledger without rows says there are no findings', () => {
  expect(renderLedger(gate({ rows: [] })).endsWith('No findings.\n')).toBe(true)
})

test('the summary gives the state, the counts, the path and each row', () => {
  const lines = ledgerSummary(gate({ rows: fixedAndDeferred }), '/t/review-findings.md').split('\n')

  expect(lines[0]).toBe('Gate fixing: fixed 1 · deferred 1. Ledger: /t/review-findings.md')
  expect(lines[1]).toBe('- F1 resolved GENERAL-2 src/tz.rs:88 a | b')
  expect(lines[2]).toBe('- F2 deferred GENERAL-18 src/tz.rs retry untested')
  expect(lines).toHaveLength(3)
})

test('open rows are counted first and apart from the fixed ones', () => {
  const rows: GateRow[] = [
    row({ id: 'F1', finding: 'GENERAL-2 src/tz.rs:88 a', disposition: 'open' }),
    row({ id: 'F2', finding: 'GENERAL-18 src/tz.rs retry untested', disposition: 'open' }),
    row({ id: 'F3', finding: 'GENERAL-7 src/tz.rs:12 b', disposition: 'fixed', verification: 'resolved' }),
  ]
  const lines = ledgerSummary(gate({ rows }), '/t/review-findings.md').split('\n')

  expect(lines[0]).toBe('Gate fixing: open 2 · fixed 1. Ledger: /t/review-findings.md')
  expect(lines[1]).toBe('- F1 open GENERAL-2 src/tz.rs:88 a')
  expect(renderLedger(gate({ rows })).endsWith('open 2 · fixed 1\n')).toBe(true)
})

test('the summary of a gate without rows says there are no findings', () => {
  const text = ledgerSummary(gate({ state: 'pass', rows: [] }), '/t/review-findings.md')

  expect(text).toBe('Gate pass: no findings. Ledger: /t/review-findings.md')
})

test('the summary asks for a decision on each row that needs one', () => {
  const rows = [...fixedAndDeferred.slice(0, 1), row({ id: 'F2', finding: 'GENERAL-18 src/tz.rs retry untested', disposition: 'needs-decision' })]
  const last = ledgerSummary(gate({ rows }), '/t/review-findings.md').split('\n').at(-1)

  expect(last).toBe('1 row waits on the person in Needs you (F2); record each answer with action decide.')
})

test('an answer carried to a later gate stays on one line, so that none of its lines reads as a row of the ledger', () => {
  const lines = ledgerSummary(gate({ rows: [] }), '/t/review-findings.md', [{ id: 'F2', answer: 'fix it\n- G2 fixed resolved' }]).split('\n')

  expect(lines.filter(line => line.startsWith('- '))).toEqual([])
  expect(lines).toContain('F2: already answered by the person ("fix it - G2 fixed resolved"); record it with action decide.')
})
