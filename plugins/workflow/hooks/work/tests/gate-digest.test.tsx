import { expect, test } from 'claude-code/testing'

import { BRANCH, type TestEngine, type TestOn, RECORDS } from './fixtures'
import { keptGate } from './gate-kit'
import { sha256, startSession } from './session-kit'
import { FAILING, GATE, host, gate, review, REVIEW, stored } from './gate-flow-kit'

const LEDGER = `${RECORDS}/review-findings.md`
const NOT_WRITTEN = `gate.json in ${RECORDS} was not written by the gate tool; call gate with action open to start the gate again.`

test('a gate the skill wrote is refused until the gate is opened again', async ($, on) => {
  const print = await sha256('diff')
  const legacy = JSON.stringify({
    version: 1,
    head: 'abc',
    fingerprint: print,
    at: 'then',
    kind: 'code',
    state: 'verifying',
    rows: [{ id: 'F1', finding: 'old finding', disposition: 'fixed', reason: '', verification: 'not-addressed' }],
  })
  const trace = host(on, { [GATE]: legacy, [REVIEW]: review('abc', [], print) })

  await startSession($)

  const refused = await gate($, { action: 'close' })

  expect(refused.text).toBe(NOT_WRITTEN)
  expect(trace.files.get(GATE)).toBe(legacy)
  expect((await gate($, { action: 'open' })).text).toBe(`Gate ledger: no findings. Ledger: ${LEDGER}`)
  expect(stored(trace)).toMatchObject({ state: 'ledger', rows: [] })
})

/** Opens the gate on the failing review, then rewrites `gate.json` by hand as an agent could: F2 rejected without the person, every fixed row resolved, and the state verifying. */
async function forgeGate($: TestEngine, on: TestOn) {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) })

  await startSession($)
  await gate($, { action: 'open' })

  const opened = stored(trace)
  const forged = JSON.stringify({
    ...JSON.parse(trace.files.get(GATE) ?? '{}'),
    state: 'verifying',
    rows: opened?.rows.map(row => (row.id === 'F2' ? { ...row, disposition: 'rejected', reason: 'not worth a test' } : { ...row, verification: 'resolved' })),
  })

  trace.files.set(GATE, forged)

  return { trace, forged }
}

test('a hand-edited gate.json is refused on close', async ($, on) => {
  const { trace, forged } = await forgeGate($, on)
  const refused = await gate($, { action: 'close' })

  expect(refused.text).toBe(NOT_WRITTEN)
  expect(trace.files.get(GATE)).toBe(forged)
})

test('open over a hand-edited gate starts a fresh one, which the gate tool then keeps', async ($, on) => {
  const { trace } = await forgeGate($, on)
  const opened = await gate($, { action: 'open' })
  const fixing = await gate($, { action: 'fixing' })

  expect(opened.text).toMatch(/^Gate ledger: open 1 · needs decision 1\./)
  expect(stored(trace)?.rows.map(row => [row.id, row.disposition, row.verification])).toEqual([
    ['F1', 'open', null],
    ['F2', 'needs-decision', null],
  ])
  expect(fixing.text).toBe('Still waiting on a decision: F2. Record each with action decide first.')
})

test('a gate and a review of version 1 continue to pass, and the gate is written back as version 2', async ($, on) => {
  const print = await sha256('diff')
  const row = { id: 'F1', rule: 'GENERAL-2', file: 'src/tz.rs', line: 88, status: 'fail', finding: 'GENERAL-2 src/tz.rs:88 x', disposition: 'fixed', reason: '', verification: null }
  const old = JSON.stringify({ version: 1, kind: 'code', branch: BRANCH, head: 'abc', fingerprint: print, tree: null, at: 'then', issue: null, state: 'fixing', rows: [row] }, null, 2) + '\n'
  const trace = host(on, { [GATE]: old, [REVIEW]: review('abc', [{ id: 'GENERAL-2', status: 'pass' }], print) }, { store: await keptGate(old) })

  await startSession($)
  await gate($, { action: 'verify' })

  expect((await gate($, { action: 'close' })).text).toMatch(/^Gate pass/)
  expect(JSON.parse(trace.files.get(GATE) ?? '{}').version).toBe(2)
})

test('a review of version 3 reads as none', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print).replace('"version":1', '"version":3') })

  await startSession($)

  expect((await gate($, { action: 'open' })).text).toMatch(/no current review/)
  expect(trace.files.has(GATE)).toBe(false)
})
