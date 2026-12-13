import { expect, test } from 'claude-code/testing'

import { partsOf } from '../view/plan-text'
import { slug } from '../view/inbox'
import { gateKey, reviewKey } from '../decisions'
import { type Host, type TestEngine, type TestOn, TREE } from './fixtures'
import { actionsOn } from '../findings/pane'
import { bodyOf, planReview } from '../view/review-plan'
import { innerColumns } from '../view/inbox-card'
import { fakeEngine } from './engine-kit'
import { row, seededGate } from './gate-kit'
import { stateHolds } from './inbox-cards-kit'
import { mountInbox, openCard } from './inbox-kit'
import { settled } from './focus-kit'
import { FINDING, GATE, KEY, LONG, openReview } from './review-kit'
import { labels, texts } from './session-kit'

const SECOND = { ...FINDING, line: 70 }
const THIRD = { ...FINDING, line: 71, text: 'Another finding of the same rule. It goes on.' }
const KEY_70 = KEY.replace(':69', ':70')
const KEY_71 = KEY.replace(':69', ':71')
const MANUAL = { id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', line: 7, text: 'decide whether the retry path needs a test' }

/** The text of each chip drawn on a mounted tab, in order. */
async function chips(ui: Awaited<ReturnType<typeof openReview>>['ui']): Promise<string[]> {
  return (await ui.findAll({ type: 'Text' })).filter(text => text.props.inverse === true).map(text => text.text.trim())
}

/** The Markdown a mounted tab drew, as it was handed to the engine. */
async function markdown(ui: Awaited<ReturnType<typeof openReview>>['ui']): Promise<string[]> {
  return (await ui.findAll({ type: 'Markdown' })).map(drawn => String(drawn.props.text))
}

test('the tab of a current review draws the verdict, its findings and the tool that failed as cards, and the gate row that is open', async ($, on) => {
  const { ui } = await openReview($, on)

  expect(await chips(ui)).toEqual(['REVIEW FAIL', 'GATE FIXING', 'FAIL', 'MANUAL', 'NOT RUN', 'GATE'])
  expect(await texts(ui)).toEqual(expect.arrayContaining(['#42 ', 'feat/42-tz', '1 pass · 1 fail · 1 manual', 'GENERAL-2', 'GENERAL-18', 'clippy', 'F2', 'GENERAL-18 retry untested', '1 rule passed']))
  expect(await chips(ui)).not.toContain('STALE')
  await ui.unmount()
})

test('a review of an older working tree is marked stale', async ($, on) => {
  const { ui } = await openReview($, on, { isStale: true })

  expect(await chips(ui)).toContain('STALE')
  await ui.unmount()
})

test('only the open finding has its text drawn as Markdown, and pressing another one opens it and folds the first', async ($, on) => {
  const { ui } = await openReview($, on, { results: [FINDING, SECOND, THIRD] })

  expect(await markdown(ui)).toEqual([LONG])
  expect((await ui.find({ key: `card-${KEY}` }))?.props.borderStyle).toBe('bold')

  await ui.press({ key: KEY_71 })
  expect(await markdown(ui)).toEqual([THIRD.text])
  expect(await Promise.all([KEY, KEY_70, KEY_71].map(async key => (await ui.find({ key: `card-${key}` }))?.props.borderStyle))).toEqual(['round', 'round', 'bold'])
  await ui.unmount()
})

test('two findings of one rule, file and line are two cards, each opened on its own', async ($, on) => {
  const { ui } = await openReview($, on, { results: [FINDING, SECOND, SECOND] })

  await ui.press({ key: `${KEY_70}-2` })
  expect(await Promise.all([KEY, KEY_70, `${KEY_70}-2`].map(async key => (await ui.find({ key: `card-${key}` }))?.props.borderStyle))).toEqual(['round', 'round', 'bold'])
  await ui.unmount()
})

test('what an earlier version kept as unfolded, gate rows and several findings, reads without harm: the first finding of them in the tab is open, and pressing one keeps only it among the findings', async ($, on) => {
  const gateRow = `review:${TREE}:gate:F2`
  const store = stateHolds(on, 'expanded', [gateRow, KEY_71, KEY_70])
  const { ui } = await openReview($, on, { results: [FINDING, SECOND, THIRD] })

  expect(await Promise.all([KEY, KEY_70, KEY_71].map(async key => (await ui.find({ key: `card-${key}` }))?.props.borderStyle))).toEqual(['round', 'bold', 'round'])
  await ui.press({ key: KEY })
  expect(store.kept).toEqual([KEY])
  await ui.unmount()
})

test('a text of any length is drawn in one part, turned to the next by Next, and a review of huge texts, paths and rows stays under the engine limit', async ($, on) => {
  const text = 'It names the zone of a time.\n'.repeat(5000)
  const huge = Array.from({ length: 60 }, (_, line) => ({ ...FINDING, line, file: `src/${'d/'.repeat(1500)}x.ts`, summary: 's'.repeat(5000), text: 'y'.repeat(300_000) }))
  const rows = Array.from({ length: 40 }, (_, at) => ({ id: `F${at}`, finding: 'f'.repeat(50_000), reason: 'r'.repeat(50_000), disposition: 'needs-decision' }))
  const { ui } = await openReview($, on, { results: [{ ...FINDING, text }, ...huge], rows })
  const [first = ''] = await markdown(ui)
  const drawn = [...(await texts(ui)), ...(await markdown(ui))].join('').length

  expect(await chips(ui)).toContain('REVIEW FAIL')
  expect([first.length <= 20_000, first === partsOf(text)[0], drawn < 100_000]).toEqual([true, true, true])
  expect(await texts(ui)).toContain(`part 1 of ${partsOf(text).length}`)
  await ui.press({ key: `next-${KEY}` })
  expect(await markdown(ui)).toEqual([partsOf(text)[1]])
  expect(await texts(ui)).toContain(`part 2 of ${partsOf(text).length}`)
  await ui.unmount()
})

test('a change to the open finding that is not kept is told, not dropped', async ($, on) => {
  on('state.set', { plugin: 'workflow', key: 'expanded' } as object, () => ({ deny: 'the store is full' }))

  const { trace, ui } = await openReview($, on, { results: [FINDING, SECOND] })

  await ui.press({ key: KEY_70 })
  await settled()
  expect(trace.toasts).toEqual([expect.stringMatching(/^The finding could not be opened: .*the store is full/)])
  await ui.unmount()
})

test('Run again and Open gate send the lead a fixed message in the person\'s name, and Open gate is not there while a gate is open', async ($, on) => {
  const closed = await openReview($, on, { gate: { ...GATE, state: 'pass' } })

  await closed.ui.press({ key: `run-${TREE}` })
  await closed.ui.press({ key: `gate-${TREE}` })
  await settled()
  expect(closed.trace.prompts).toEqual([`Please run workflow:review again on the branch \`feat/42-tz\` in \`${TREE}\`.`, `Please open a review gate with workflow:review-gate on the branch \`feat/42-tz\` in \`${TREE}\`.`])
  await closed.ui.unmount()
})

test('while a gate is open there is no Open gate button', async ($, on) => {
  const { ui } = await openReview($, on)

  expect(await labels(ui)).toEqual(expect.arrayContaining(['Run again']))
  expect(await labels(ui)).not.toContain('Open gate')
  await ui.unmount()
})

test('a message to the lead that the engine does not take is told to the person', async ($, on) => {
  const { trace, ui } = await openReview($, on, { host: { isPromptRefused: true } })

  await ui.press({ key: `run-${TREE}` })
  await settled()
  expect(trace.toasts).toEqual([expect.stringMatching(/^The lead could not be told: /)])
  await ui.unmount()
})

/** A session whose gate holds a row that waits for the person and whose review has that row's finding and a manual line; the tab, the trace and the key of the row's card. */
async function waitingSession($: TestEngine, on: TestOn, host: Partial<Host> = {}) {
  const waiting = row({ id: 'F2', rule: 'GENERAL-18', file: 'src/tz.rs', finding: 'retry untested', disposition: 'needs-decision' })
  const { files, store } = await seededGate([waiting])
  const session = await openReview($, on, { gate: null, results: [MANUAL, { ...FINDING, text: 'x' }], host: { ...host, files, store } })

  return { ...session, rowKey: `review:${TREE}:gate:F2`, manualKey: `review:${TREE}:GENERAL-18:src/tz.rs:7` }
}

test('pressing the way to a gate row that waits opens its card in Needs you and shows the tab', async ($, on) => {
  const { trace, ui, rowKey } = await waitingSession($, on)

  await ui.press({ key: `answer-${rowKey}` })
  await settled()

  const inbox = await mountInbox($)

  expect(trace.opens.at(-1)).toMatchObject({ id: 'workflow-inbox', focus: true })
  expect(await openCard(inbox)).toBe(slug(`g:${TREE}:${gateKey('F2', 'retry untested')}`))
  expect(trace.toasts).toEqual([])
  await inbox.unmount()
  await ui.unmount()
})

test('when the engine does not place Needs you the person is told why', async ($, on) => {
  const { trace, ui, rowKey } = await waitingSession($, on, { undocked: 'the terminal is too narrow' })

  await ui.press({ key: `answer-${rowKey}` })
  await settled()
  expect(trace.toasts).toEqual(['Needs you could not be shown: the terminal is too narrow'])
  await ui.unmount()
})

test('an open manual finding that waits has a way to its card in Needs you, which is where it is answered', async ($, on) => {
  const { files } = await seededGate([])
  const { trace, ui } = await openReview($, on, { gate: null, results: [MANUAL], host: { files: { ...files } } })
  const key = `review:${TREE}:GENERAL-18:src/tz.rs:7`

  await ui.press({ key: `answer-${key}` })
  await settled()

  const inbox = await mountInbox($)

  expect(await openCard(inbox)).toMatch(/^m-/)
  expect(trace.toasts).toEqual([])
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  await inbox.unmount()
  await ui.unmount()
})

test('the open finding shows the lines around its place, read from the worktree', async ($, on) => {
  const source = Array.from({ length: 80 }, (_, at) => `line ${at + 1}`).join('\n')
  const { ui } = await openReview($, on, { results: [FINDING], host: { files: { [`${TREE}/src/inbox/store.ts`]: source } } })

  expect((await ui.findAll({ type: 'Code' })).map(code => [code.props.path, code.props.source, code.props.startLine])).toEqual([['src/inbox/store.ts', 'line 66\nline 67\nline 68\nline 69\nline 70\nline 71\nline 72', 66]])
  await ui.unmount()
})

test('the open finding shows the fix of its review as a diff', async ($, on) => {
  const { ui } = await openReview($, on, { results: [{ ...FINDING, fix: '@@ -69 +69 @@\n-a\n+b\n' }] })

  expect((await ui.findAll({ type: 'Code' })).map(code => code.props.format)).toEqual(['diff'])
  await ui.unmount()
})

test('a checkout with a review and no gate has no gate chip and no gate section', async ($, on) => {
  const { ui } = await openReview($, on, { gate: null })

  expect(await chips(ui)).toEqual(['REVIEW FAIL', 'FAIL', 'MANUAL', 'NOT RUN'])
  expect((await texts(ui)).some(text => text.startsWith('GATE'))).toBe(false)
  await ui.unmount()
})

test('a gate row answered or gone when its way is pressed says that it no longer waits in Needs you', async () => {
  const { $, toasts } = fakeEngine()
  const { answer } = actionsOn($, planReview([]), new Map([['key', 'g:gone']]))

  answer('key')
  await settled()
  expect(toasts).toEqual(['Needs you could not be shown: it no longer waits in Needs you'])
})

test('pressing the way of the second of two manual findings of one rule, file and text opens its own card in Needs you', async ($, on) => {
  const { files } = await seededGate([])
  const second = { ...MANUAL, line: 70 }
  const { ui } = await openReview($, on, { gate: null, results: [MANUAL, second], host: { files: { ...files } } })

  await ui.press({ key: `review:${TREE}:GENERAL-18:src/tz.rs:70` })
  await ui.press({ key: `answer-review:${TREE}:GENERAL-18:src/tz.rs:70` })
  await settled()

  const inbox = await mountInbox($)

  expect(await openCard(inbox)).toBe(slug(`m:${TREE}:${reviewKey('GENERAL-18', 'src/tz.rs')}:GENERAL-18 src/tz.rs:70 ${MANUAL.text}`))
  await inbox.unmount()
  await ui.unmount()
})

test('a fix over the limits is not drawn in the tab, which shows the lines around the place and says the fix was too long', async ($, on) => {
  const source = Array.from({ length: 80 }, (_, at) => `line ${at + 1}`).join('\n')
  const huge = `@@ -69 +69 @@\n+${'x'.repeat(200_000)}`
  const { ui } = await openReview($, on, { results: [{ ...FINDING, fix: huge }], host: { files: { [`${TREE}/src/inbox/store.ts`]: source } } })

  expect((await ui.findAll({ type: 'Code' })).map(code => [code.props.format, code.props.startLine])).toEqual([[undefined, 66]])
  expect(await texts(ui)).toContain('The fix of the review was too long to show.')
  await ui.unmount()
})

/** The files of a worktree whose finding has lines to show. */
const STORE_FILES = { [`${TREE}/src/inbox/store.ts`]: Array.from({ length: 80 }, (_, at) => `line ${at + 1}`).join('\n') }

test('the code of the open finding of a stale review says that the lines may have moved', async ($, on) => {
  const { ui } = await openReview($, on, { isStale: true, results: [FINDING], host: { files: STORE_FILES } })

  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('src/inbox/store.ts:69 (the review is stale: the lines may have moved)')
  await ui.unmount()
})

test('the code of the open finding of a current review carries no such note', async ($, on) => {
  const { ui } = await openReview($, on, { results: [FINDING], host: { files: STORE_FILES } })
  const drawn = JSON.stringify(await ui.findAll({ type: 'Text' }))

  expect(drawn).toContain('src/inbox/store.ts:69')
  expect(drawn).not.toContain('may have moved')
  await ui.unmount()
})

const SENTENCE = `${'The question text is written to the file without any escaping and a newline in it breaks the format '.repeat(2).trim()}.`
const ROW_KEY = `review:${TREE}:gate:F2`
const LONG_ROW = { id: 'F2', finding: 'The retry path has no test. '.repeat(8).trim(), reason: 'There is no harness for it yet, so the test waits. '.repeat(6).trim(), disposition: 'needs-decision' }

test('a one-sentence finding too long for its line is read whole in its body at 48 columns, and a short one draws no body', async ($, on) => {
  const cut = { ...FINDING, text: SENTENCE }
  const short = { text: 'Escape it before writing.' }
  const result = (text: string) => ({ id: 'G', by: '', status: 'fail' as const, file: null, line: null, summary: '', text, fix: '', isFixLong: false })

  expect(bodyOf(result(SENTENCE), 0, innerColumns(48))?.text).toBe(SENTENCE)
  expect(bodyOf(result(short.text), 0, innerColumns(48))).toBeNull()

  const { ui } = await openReview($, on, { results: [cut] })

  expect(await markdown(ui)).toEqual([SENTENCE])
  await ui.unmount()
})

test('a short one-sentence finding draws no body in the tab', async ($, on) => {
  const { ui } = await openReview($, on, { results: [{ ...FINDING, text: 'Escape it before writing.' }] })

  expect(await markdown(ui)).toEqual([])
  await ui.unmount()
})

test('pressing a gate row opens it whole, finding and reason as Markdown, and folds the finding that was open', async ($, on) => {
  const { ui } = await openReview($, on, { results: [FINDING], rows: [LONG_ROW] })

  expect(await markdown(ui)).toEqual([LONG])
  await ui.press({ key: ROW_KEY })
  expect(await markdown(ui)).toEqual([LONG_ROW.finding, LONG_ROW.reason])
  expect((await ui.find({ key: `card-${ROW_KEY}` }))?.props.borderStyle).toBe('bold')
  expect((await ui.find({ key: `card-${KEY}` }))?.props.borderStyle).toBe('round')
  await ui.unmount()
})

test('a very long reason of a gate row is turned through in parts', async ($, on) => {
  const reason = 'It names the zone of a time.\n'.repeat(1000)
  const { ui } = await openReview($, on, { results: [], rows: [{ ...LONG_ROW, reason }] })

  await ui.press({ key: ROW_KEY })
  expect(await markdown(ui)).toEqual([LONG_ROW.finding, partsOf(reason)[0]])
  expect(await texts(ui)).toContain(`part 1 of ${partsOf(reason).length}`)
  await ui.press({ key: `next-${ROW_KEY}` })
  expect(await markdown(ui)).toEqual([partsOf(reason)[1]])
  await ui.unmount()
})
