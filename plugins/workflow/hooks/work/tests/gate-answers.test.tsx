import { expect, test } from 'claude-code/testing'

import { findingKey, gateAnswersKey, gateKey, reviewKey } from '../decisions'
import { BRANCH, ROOT, type TestEngine, RECORDS } from './fixtures'
import { sha256, startSession } from './session-kit'
import { FAILING, F2, gate, host, review, REVIEW, stored } from './gate-flow-kit'
import { manualKey, openInbox, pick, titles } from './inbox-kit'

const MANUAL = manualKey('GENERAL-18', 'src/io.rs', 'new retry path has no test')
const WAITS = "F2 waits on the person's answer in the /work Needs you tab; record it with decide once the answer arrives."
const DECISIONS = `${RECORDS}/decisions.json`

/** The Needs you tab after pressing `button` on the manual line, and sending: the person's answer to it. */
async function answerManual($: TestEngine, button: string, key = MANUAL) {
  const ui = await openInbox($)

  if (button === 'yolo') await ui.press({ key: 'yolo' })
  else {
    await pick(ui, key, 0)
    await ui.press({ key: 'send' })
  }

  await ui.unmount()
}

async function shown($: TestEngine): Promise<string[]> {
  const ui = await openInbox($)
  const found = await titles(ui)

  await ui.unmount()

  return found
}

async function rowsOnTab($: TestEngine): Promise<string[]> {
  return (await shown($)).filter(title => title.startsWith('F'))
}

test('an answer to the manual finding is taken for the gate row made from it', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) })

  await startSession($)
  await answerManual($, 'send')

  const opened = await gate($, { action: 'open' })

  expect(opened.text).toContain('F2: already answered by the person ("fix it"); record it with action decide.')
  expect(opened.text).not.toContain('waits on the person')
  expect(await rowsOnTab($)).toEqual([])

  const decided = await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })

  expect(decided.text).not.toBe(WAITS)
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('fixed')
})

test('Let the agent decide on the manual finding lets the agent decide its row', async ($, on) => {
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')) })

  await startSession($)
  await answerManual($, 'yolo')
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })

  expect(await rowsOnTab($)).toEqual([])
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('fixed')
})

test('a finding that reads differently is asked again', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', FAILING, print) })

  await startSession($)
  await answerManual($, 'send')
  trace.files.set(REVIEW, review('abc', [FAILING[0] ?? {}, { ...FAILING[1], text: 'the retry path swallows its error' }], print))
  await gate($, { action: 'open' })

  expect(await rowsOnTab($)).toEqual(['F2 GENERAL-18 src/io.rs the retry path swallows its error'])
  expect((await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })).text).toBe(WAITS)
})

test('an answer found only in decisions.json is asked again', async ($, on) => {
  const written = { version: 1, decisions: [{ key: reviewKey('GENERAL-18', 'src/io.rs'), kind: 'review', id: 'GENERAL-18', subject: 'src/io.rs', question: 'new retry path has no test', answer: 'fix it', at: 'then' }] }
  const trace = host(on, { [REVIEW]: review('abc', FAILING, await sha256('diff')), [DECISIONS]: JSON.stringify(written) })

  await startSession($)
  await gate($, { action: 'open' })

  expect(await rowsOnTab($)).toEqual(['F2 ' + F2])
  expect((await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })).text).toBe(WAITS)
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('needs-decision')
})

const ASKED = [FAILING[0] ?? {}, FAILING[1] ?? {}]

/** A host that answered the manual line, then has `results` as the review the gate opens over; the row F2 as the gate answers a decide of it. */
async function decideOver($: TestEngine, on: Parameters<typeof host>[0], results: Record<string, unknown>[]) {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', ASKED, print) })

  await startSession($)
  await answerManual($, 'send')
  trace.files.set(REVIEW, review('abc', results, print))
  await gate($, { action: 'open' })

  return { text: (await gate($, { action: 'decide', row: 'F2', disposition: 'rejected', reason: 'no' })).text, rows: await rowsOnTab($) }
}

test('a finding that only ends like the answered one is asked', async ($, on) => {
  const { text, rows } = await decideOver($, on, [ASKED[0] ?? {}, { ...ASKED[1], text: 'the admin route has no role check and new retry path has no test' }])

  expect(text).toBe(WAITS)
  expect(rows).toHaveLength(1)
})

test('the same finding on another line is asked', async ($, on) => {
  const { text, rows } = await decideOver($, on, [ASKED[0] ?? {}, { ...ASKED[1], line: 900 }])

  expect(text).toBe(WAITS)
  expect(rows).toEqual(['F2 GENERAL-18 src/io.rs:900 new retry path has no test'])
})

const OTHER = 'the admin delete route ships without a role check'

test('answering one of two findings of a rule and file leaves the other asked, also after a reload', async ($, on) => {
  const print = await sha256('diff')
  const second = { ...FAILING[1], line: 90, text: OTHER }
  const trace = host(on, { [REVIEW]: review('abc', [FAILING[0] ?? {}, { ...FAILING[1], line: 5 }, second], print) })

  await startSession($)
  await answerManual($, 'send', manualKey('GENERAL-18', 'src/io.rs', 'new retry path has no test', 5))

  const tab = async () => (await shown($)).filter(title => title.startsWith('GENERAL-18'))

  expect(await tab()).toEqual([`GENERAL-18 src/io.rs:90 ${OTHER}`])
  await startSession($)
  expect(await tab()).toEqual([`GENERAL-18 src/io.rs:90 ${OTHER}`])
  await gate($, { action: 'open' })
  expect(await rowsOnTab($)).toEqual([`F3 GENERAL-18 src/io.rs:90 ${OTHER}`])
  expect((await gate($, { action: 'decide', row: 'F3', disposition: 'rejected', reason: 'no' })).text).toBe(WAITS.replace('F2', 'F3'))
  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.disposition).toBe('needs-decision')
})

test('a draft on one finding does not move to a reworded one', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', ASKED, print) })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, MANUAL, 0)
  await ui.unmount()
  trace.files.set(REVIEW, review('abc', [ASKED[0] ?? {}, { ...ASKED[1], text: OTHER }], print))
  await startSession($)

  const again = await openInbox($)
  const drawn = (await again.findAll({ type: 'Text' })).map(text => text.text)

  expect(drawn).toContain(`GENERAL-18 src/io.rs ${OTHER}`)
  expect(drawn.some(text => text.startsWith('→'))).toBe(false)
  await again.unmount()
})

test('verify carries the answer to a row that a later review opens', async ($, on) => {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', [FAILING[0] ?? {}], print) })

  await startSession($)
  await gate($, { action: 'open' })
  trace.files.set(REVIEW, review('abc', ASKED, print))
  await gate($, { action: 'fixing' })
  await answerManual($, 'send')

  const verified = await gate($, { action: 'verify' })

  expect(verified.text).toContain('F2: already answered by the person ("fix it")')
  expect((await gate($, { action: 'decide', row: 'F2', disposition: 'fixed' })).text).not.toBe(WAITS)
})

test('an answer the store does not take for the gate is reported on the tab', async ($, on) => {
  const print = await sha256('diff')
  const refused = host(on, { [REVIEW]: review('abc', ASKED, print) }, { racedStore: { key: gateAnswersKey(ROOT), value: null, times: 3 } })

  await startSession($)
  await answerManual($, 'send')
  expect(refused.toasts.join('\n')).toContain('could not be kept for the gate')
})

test('a row whose answer cannot be carried to it says so', async ($, on) => {
  const print = await sha256('diff')
  const kept = { [gateAnswersKey(ROOT)]: { version: 1, answers: [{ branch: BRANCH, key: findingKey(F2), answer: 'fix it', at: 'then' }] } }

  host(on, { [REVIEW]: review('abc', ASKED, print) }, { store: kept, racedStore: { key: gateAnswersKey(ROOT), value: kept[gateAnswersKey(ROOT)], times: 3 } })
  await startSession($)

  expect((await gate($, { action: 'open' })).text).toContain('could not be carried to the gate rows')
})

test('the latest answer to a finding counts over one carried in an earlier gate', async ($, on) => {
  const answer = (key: string, said: string) => ({ branch: BRANCH, key, answer: said, at: 'then' })
  const store = { [gateAnswersKey(ROOT)]: { version: 1, answers: [answer(gateKey('F2', F2), 'ignore'), answer(findingKey(F2), 'fix it')] } }
  const trace = host(on, { [REVIEW]: review('abc', ASKED, await sha256('diff')) }, { store })

  await startSession($)
  await gate($, { action: 'open' })
  await gate($, { action: 'decide', row: 'F2', disposition: 'deferred' })

  expect(stored(trace)?.rows.find(row => row.id === 'F2')?.reason).toBe("The user's answer: fix it")
})

test('decide names the rows that are already answered, and none waits', async ($, on) => {
  const answer = (finding: string) => ({ branch: BRANCH, key: findingKey(finding), answer: 'fix it', at: 'then' })
  const second = { ...FAILING[1], file: 'src/other.rs' }
  const rows = ['GENERAL-18 src/io.rs new retry path has no test', 'GENERAL-18 src/other.rs new retry path has no test']
  const store = { [gateAnswersKey(ROOT)]: { version: 1, answers: rows.map(answer) } }

  host(on, { [REVIEW]: review('abc', [ASKED[1] ?? {}, second], await sha256('diff')) }, { store })
  await startSession($)
  await gate($, { action: 'open' })

  const decided = await gate($, { action: 'decide', row: 'F1', disposition: 'fixed' })

  expect(decided.text).toContain('F2: already answered by the person ("fix it")')
  expect(decided.text).not.toContain('waits on the person')
})

test('two findings of a rule and file answered in separate sends are both kept, so neither is asked again', async ($, on) => {
  const first = { ...FAILING[1], line: 5 }
  const second = { ...FAILING[1], line: 90, text: OTHER }
  const trace = host(on, { [REVIEW]: review('abc', [first, second], await sha256('diff')) })

  await startSession($)
  await answerManual($, 'send', manualKey('GENERAL-18', 'src/io.rs', 'new retry path has no test', 5))
  await answerManual($, 'send', manualKey('GENERAL-18', 'src/io.rs', OTHER, 90))
  await startSession($)

  expect(await shown($)).toEqual([])
  expect(JSON.parse(trace.files.get(DECISIONS) ?? '{}').decisions.filter((one: { kind: string }) => one.kind === 'review')).toHaveLength(2)
})
