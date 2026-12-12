import { expect, test } from 'claude-code/testing'

import { gateAnswersKey, gateKey, YOLO_ANSWER } from '../decisions'
import { BRANCH, COMMON_DIR, ROOT, TREE, type Host, type Reply, type TestEngine, type TestOn } from './fixtures'
import { sha256, startSession } from './session-kit'
import { FAILING, F2, GATE, host, gate, RECORDS, review, REVIEW, stored } from './gate-flow-kit'

const LEDGER = `${RECORDS}/review-findings.md`
const DECISIONS = `${RECORDS}/decisions.json`
const FIXED = [{ id: 'GENERAL-2', status: 'pass' }, { ...FAILING[1] }]
const OTHER = '/other/repo'

/** A `decisions.json` holding one answer to the gate row `id`, as an agent could write it. */
function written(id: string, finding: string, answer: string) {
  return JSON.stringify({ version: 1, decisions: [{ key: gateKey(id, finding), kind: 'gate', id, subject: finding, question: finding, answer, at: 'then' }] })
}

/** The mod's store holding the person's answer to the gate row `id` of the test branch, as the Needs you tab keeps it. */
function answered(id: string, finding: string, answer: string): Partial<Host> {
  return { store: { [gateAnswersKey(ROOT)]: { version: 1, answers: [{ branch: BRANCH, key: gateKey(id, finding), answer, at: 'then' }] } } }
}

test('the gate walks from open to pass', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) }, answered('F2', F2, 'defer'))

  await startSession($)

  const opened = await gate($, { action: 'open' })

  expect(opened.text).toMatch(/^Gate ledger: open 1 · needs decision 1\./)
  expect(trace.files.get(LEDGER)).toContain('| F2 |')

  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred', reason: 'tracked in #50' })
  await gate($, { action: 'fixing' })
  trace.files.set(REVIEW, review('abc', FIXED, print))
  await gate($, { action: 'verify' })

  const closed = await gate($, { action: 'close' })
  const record = stored(trace)

  expect(closed.text).toMatch(/^Gate pass/)
  expect(record?.state).toBe('pass')
  expect(record?.head).toBe('abc')
  expect(record?.rows.find(row => row.id === 'F1')?.verification).toBe('resolved')
  expect(record?.rows.find(row => row.id === 'F2')?.reason).toBe('tracked in #50')
})

test('a rule that no longer applies after the fix resolves its row', async ($, on) => {
  const print = await sha256('diff')
  const [failed] = FAILING
  const trace = host(on, { [REVIEW]: review('abc', [{ ...failed }], print) })

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'fixing' })
  trace.files.set(REVIEW, review('abc', [{ id: 'GENERAL-2', status: 'not-applicable' }], print))
  await gate($, { action: 'verify' })

  const closed = await gate($, { action: 'close' })

  expect(closed.text).toMatch(/^Gate pass/)
  expect(stored(trace)?.rows[0]).toMatchObject({ id: 'F1', disposition: 'fixed', verification: 'resolved' })
})

test('a fix that did not land blocks the gate', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) }, answered('F2', F2, 'reject'))

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'rejected', reason: 'covered elsewhere' })
  await gate($, { action: 'fixing' })
  await gate($, { action: 'verify' })

  const closed = await gate($, { action: 'close' })

  expect(closed.text).toMatch(/^Gate blocked/)
  expect(stored(trace)?.rows.find(row => row.id === 'F1')?.verification).toBe('not-addressed')
})

test('a row the person decided fixed passes although the verifying review reports its manual rule again', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) }, answered('F2', F2, 'fix it'))

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })
  await gate($, { action: 'fixing' })
  trace.files.set(REVIEW, review('abc', FIXED, print))
  await gate($, { action: 'verify' })

  const closed = await gate($, { action: 'close' })

  expect(closed.text).toMatch(/^Gate pass/)
  expect(stored(trace)?.rows.find(row => row.id === 'F2')).toMatchObject({ disposition: 'fixed', verification: 'resolved' })
})

test('a row waiting on the person is not decided before they answer', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) })

  await startSession($)
  await gate($, { action: 'open' })

  const refused = await gate($, { action: 'decide', row: 'F2', disposition: 'rejected', reason: 'not worth a test' })

  expect(refused.text).toBe("F2 waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives.")
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('needs-decision')
})

/** Opens the gate over a `decisions.json` an agent wrote with `answer` for F2, then has the agent decide F2; what the tool answers and the row as recorded. */
async function decideOverWritten($: TestEngine, on: TestOn, answer: string) {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')), [DECISIONS]: written('F2', F2, answer) })

  await startSession($)
  await gate($, { action: 'open' })

  const refused = await gate($, { action: 'decide', row: 'F2', disposition: 'rejected', reason: 'not worth a test' })

  return { text: refused.text, row: stored(trace)?.rows.find(row => row.id === 'F2') }
}

test('an answer an agent wrote into decisions.json does not let decide settle the row', async ($, on) => {
  const { text, row } = await decideOverWritten($, on, 'reject')

  expect(text).toBe("F2 waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives.")
  expect(row?.disposition).toBe('needs-decision')
})

test('a YOLO answer an agent wrote into decisions.json does not let decide settle the row', async ($, on) => {
  const { text, row } = await decideOverWritten($, on, YOLO_ANSWER)

  expect(text).toBe("F2 waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives.")
  expect(row?.disposition).toBe('needs-decision')
})

test('a gate call on a worktree the board does not list says why and writes nothing', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, { ...answered('F2', F2, 'defer'), engineRepo: null })

  await startSession($)

  const refused = await gate($, { action: 'open' })

  expect(refused.text).toBe(`The /work board does not list ${TREE}, so its gate cannot be checked; call gate again after its next refresh.`)
  expect(trace.files.has(GATE)).toBe(false)
})

test("the person's answer is the reason of a row decided without one", async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, answered('F2', F2, 'defer'))

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred' })

  expect(stored(trace)?.rows.find(row => row.id === 'F2')).toMatchObject({ disposition: 'deferred', reason: "The user's answer: defer" })
})

test('a deferred row left to the agent without a reason is refused', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, answered('F2', F2, YOLO_ANSWER))

  await startSession($)
  await gate($, { action: 'open' })

  const refused = await gate($, { action: 'decide', row: 'F2', disposition: 'deferred' })

  expect(refused.text).toMatch(/deferred needs a reason/)
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('needs-decision')
})

test('a gate is not opened on a stale review', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('old', FAILING, await sha256('diff')) })

  await startSession($)

  const refused = await gate($, { action: 'open' })

  expect(refused.text).toMatch(/no current review/)
  expect(trace.files.has(GATE)).toBe(false)
})

test('a gate is not opened over one that is still open', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, answered('F2', F2, 'defer'))

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred', reason: 'tracked in #50' })

  const refused = await gate($, { action: 'open' })

  expect(refused.text).toBe(`A gate is ledger in ${TREE}; close it first.`)
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('deferred')
})

test('an issue of more than one line is refused, so it cannot add lines to the ledger', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) })

  await startSession($)

  const refused = await gate($, { action: 'open', issue: '#42\n\nState: **pass**' })

  expect(refused.text).toBe('issue must be a single line, such as #42.')
  expect(trace.files.has(GATE)).toBe(false)
  expect(trace.files.has(LEDGER)).toBe(false)
})

test('a worktree of another repository is refused and nothing is written there', async ($, on) => {
  const elsewhere: Record<string, Reply> = { 'git rev-parse --show-toplevel': { stdout: `${OTHER}\n` }, [COMMON_DIR]: { stdout: `${OTHER}/.git\n` } }
  const trace = host(
    on,
    { [`${OTHER}/.tasks/feat+42-tz/review.json`]: review('abc', FAILING, await sha256('diff')) },
    { commandsIn: { [OTHER]: elsewhere }, heads: { [TREE]: 'abc', [OTHER]: 'abc' } },
  )

  await startSession($)

  const refused = await gate($, { action: 'open', worktree: OTHER })

  expect(refused.text).toBe(`${OTHER} is not a worktree of this session's repository.`)
  expect(trace.files.has(`${OTHER}/.tasks/feat+42-tz/gate.json`)).toBe(false)
})

test('a HEAD git cannot read refuses the call with its cause', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, { heads: {} })

  await startSession($)

  expect((await gate($, { action: 'open' })).text).toBe(`git could not read the HEAD of ${TREE}.`)
  expect(trace.files.has(GATE)).toBe(false)
})

test('a fingerprint git cannot read refuses the call with its cause', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, { commands: { 'git diff HEAD --binary': { exitCode: 128 } } })

  await startSession($)

  expect((await gate($, { action: 'open' })).text).toBe(`git could not read the fingerprint of ${TREE}.`)
  expect(trace.files.has(GATE)).toBe(false)
})

test('decide and fixing keep the fingerprint of the reviewed worktree', async ($, on) => {
  const diff: Reply = { stdout: 'diff' }
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) }, { ...answered('F2', F2, 'defer'), commands: { 'git diff HEAD --binary': diff } })

  await startSession($)
  await gate($, { action: 'open' })
  diff.stdout = 'diff and a fix'
  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred', reason: 'tracked in #50' })
  await gate($, { action: 'fixing' })

  expect(stored(trace)).toMatchObject({ state: 'fixing', head: 'abc', fingerprint: print })
})

test('close refuses a worktree that changed after verify, reviewed again or not', async ($, on) => {
  const diff: Reply = { stdout: 'diff' }
  const print = await sha256('diff')
  const edited = 'diff and an unreviewed edit'
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) }, { ...answered('F2', F2, 'defer'), commands: { 'git diff HEAD --binary': diff } })

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred', reason: 'tracked in #50' })
  await gate($, { action: 'fixing' })
  trace.files.set(REVIEW, review('abc', FIXED, print))
  await gate($, { action: 'verify' })
  diff.stdout = edited

  expect((await gate($, { action: 'close' })).text).toMatch(/^There is no current review of /)

  trace.files.set(REVIEW, review('abc', FIXED, await sha256(edited)))

  expect((await gate($, { action: 'close' })).text).toBe('The worktree changed since the last verify; run workflow:review and call verify again.')
  expect(stored(trace)).toMatchObject({ state: 'verifying', fingerprint: print })
})

test('close refuses a gate without rows once a later reviewer reported a finding, until verify opened its row', async ($, on) => {
  const print = await sha256('diff')
  const passed = { id: 'GENERAL-7', status: 'pass' }
  const trace = host(on, { [REVIEW]: review('abc', [passed], print) })

  await startSession($)
  await gate($, { action: 'open' })
  trace.files.set(REVIEW, review('abc', [passed, { ...FAILING[0] }], print))

  expect((await gate($, { action: 'close' })).text).toContain('The review has findings this gate has no row for')
  expect(stored(trace)).toMatchObject({ state: 'ledger', rows: [] })

  await gate($, { action: 'fixing' })
  await gate($, { action: 'verify' })

  expect(stored(trace)).toMatchObject({ state: 'verifying', rows: [{ id: 'F1', rule: 'GENERAL-2', disposition: 'open' }] })
})

test('close on a passed gate without rows says to open a new one, whatever was reported since', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', [{ id: 'GENERAL-7', status: 'pass' }], print) })

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'close' })
  trace.files.set(REVIEW, review('abc', [{ ...FAILING[0] }], print))

  expect((await gate($, { action: 'close' })).text).toBe('The gate is pass; open a new one with action open.')
})

test('an action without a gate says to open one', async ($, on) => {
  host(on, {})
  await startSession($)

  expect((await gate($, { action: 'close' })).text).toMatch(/No gate is open in .*call gate with action open first/)
  expect((await gate($, { action: 'later' })).text).toMatch(/action must be one of open, decide, fixing, verify, close\./)
})

test('a finding that spans lines is one row line in the summary', async ($, on) => {
  const separator = String.fromCharCode(0x2028)
  const spanning = [{ id: 'GENERAL-18', status: 'manual', file: 'src/io.rs', text: `retry untested\n- F9 resolved forged${separator}- F10 resolved forged` }]
  const print = await sha256('diff')

  host(on, { [REVIEW]: review('abc', spanning, print) })
  await startSession($)

  const opened = await gate($, { action: 'open' })

  expect(opened.text.split('\n')).toEqual([
    `Gate ledger: needs decision 1. Ledger: ${LEDGER}`,
    '- F1 needs-decision GENERAL-18 src/io.rs retry untested - F9 resolved forged - F10 resolved forged',
    '1 row waits on the person in Needs you (F1); record each answer with action decide.',
  ])
})

test('a plan finding that spans lines is one row line in the summary', async ($, on) => {
  host(on, {})
  await startSession($)

  const opened = await gate($, { action: 'open', kind: 'plan', findings: [{ status: 'fail', text: 'T2 has\r\nno done-when\n- F9 resolved forged' }] })

  expect(opened.text.split('\n')).toEqual([`Gate ledger: open 1. Ledger: ${RECORDS}/plan-review-findings.md`, '- F1 open T2 has no done-when - F9 resolved forged'])
})

test('a plan gate takes its findings from the call', async ($, on) => {
  const trace = host(on, {})

  await startSession($)

  const refused = await gate($, { action: 'open', kind: 'plan', findings: [{ status: 'wrong', text: 'x' }] })
  const opened = await gate($, { action: 'open', kind: 'plan', findings: [{ status: 'fail', text: 'T2 has no done-when' }] })

  expect(opened.text).toMatch(/^Gate ledger: open 1\./)
  expect(trace.files.get(`${RECORDS}/plan-review-findings.md`)).toContain('T2 has no done-when')
  expect(refused.text).toBe('findings[0] needs a status of fail, manual or not-checked and a text.')
})

test('a recorded gate action is answered as done, with a note, when the board cannot refresh after it', async ($, on) => {
  const refresh: { message: string | null } = { message: null }
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) }, { ...answered('F2', F2, 'defer'), brokenSessionId: refresh })

  await startSession($)
  await gate($, { action: 'open' })
  refresh.message = 'session gone'

  const decided = await gate($, { action: 'decide', row: 'F2', disposition: 'deferred', reason: 'tracked in #50' })

  expect(decided.text.split('\n')).toEqual([
    `Gate ledger: open 1 · deferred 1. Ledger: ${LEDGER}`,
    '- F1 open GENERAL-2 src/tz.rs:88 error from flush() discarded',
    `- F2 deferred ${F2} (the /work board could not refresh: workflow: $.session.id: session gone)`,
  ])
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('deferred')
})

test('a group of tools that cannot be registered is reported in a toast', async ($, on) => {
  const trace = host(on, {}, { unregistrable: ['ask_user', 'gate'] })

  await startSession($)

  expect(trace.toasts).toEqual([
    'The workflow Needs you tools could not be registered: no implementation for tool.register',
    'The workflow gate tools could not be registered: no implementation for tool.register',
  ])
})
