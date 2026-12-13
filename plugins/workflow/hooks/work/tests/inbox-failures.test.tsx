import { expect, test } from 'claude-code/testing'

import { slug } from '../view/inbox'
import { fakeHost, type Host, NO_FORGE, REQUEST, ROOT, type TestEngine, type TestOn } from './fixtures'
import { ask, openInbox, openItem, pick, request, shownText, titles } from './inbox-kit'
import { startSession } from './session-kit'

const Q1 = `q:${ROOT}:Q1`
const Q2 = `q:${ROOT}:Q2`
const DONE = { number: 12, kind: 'fix', summary: 'typo fixed', at: 'then' }
const NOTICE = `d:12:fix:then::${DONE.summary}`

/** Makes the writes of a value of the mod's `$.state` fail, all of them or those while `isFull`. */
function unwritable(on: TestOn, key: 'focus' | 'drafts' | 'seen', isFull = () => true) {
  on('state.set', { plugin: 'workflow', key } as object, (_, e, next) => (isFull() ? { deny: 'the disk is full' } : next(e)))
}

/** The tab open on two questions and a notice of the watcher, the host it runs on, and what that kept. */
async function twoAsked($: TestEngine, on: TestOn, extra: Partial<Host> = {}) {
  const host: Host = { commands: NO_FORGE, files: { [REQUEST]: request([DONE]) }, ...extra }
  const trace = fakeHost(on, host)

  await startSession($)
  await ask($, 'Which flag?', { options: ['--tz', '--zone'] })
  await ask($, 'Which port?')

  const ui = await openInbox($)

  trace.toasts.length = 0

  return { host, trace, ui }
}

test('an option that is picked is kept when the focus cannot be written', async ($, on) => {
  unwritable(on, 'focus')

  const { trace, ui } = await twoAsked($, on)

  await ui.press({ key: `choice-${slug(Q1)}-0` })
  expect((await ui.find({ key: `open-${slug(Q1)}` }))?.text).toBe('✓ Q1 Which flag? --tz')
  expect(trace.toasts).toEqual([])
  await ui.unmount()
})

test('an option or a note that cannot be kept is told to the person', async ($, on) => {
  unwritable(on, 'drafts')

  const { trace, ui } = await twoAsked($, on)

  await ui.press({ key: `choice-${slug(Q1)}-0` })
  await ui.input({ key: `answer-${slug(Q1)}`, text: 'both' })
  expect(trace.toasts).toEqual(Array(2).fill(expect.stringMatching(/^Your change was not kept: .*the disk is full/)))
  await ui.unmount()
})

test('a card that cannot be opened is told to the person', async ($, on) => {
  unwritable(on, 'focus')

  const { trace, ui } = await twoAsked($, on)

  await openItem(ui, Q2)
  expect(trace.toasts).toEqual([expect.stringMatching(/^The card could not be opened: .*the disk is full/)])
  await ui.unmount()
})

for (const button of ['send', 'yolo']) {
  test(`answers that do not reach the session on ${button} are told to the person`, async ($, on) => {
    const { trace, ui } = await twoAsked($, on, { isPromptRefused: true })

    await pick(ui, Q1, 0)
    await ui.press({ key: button })
    expect(trace.toasts).toEqual([expect.stringMatching(/^Your answers were not sent: ./)])
    await ui.unmount()
  })
}

test('a tab that cannot refresh after Send is told to the person, as another thing than answers that were not sent', async ($, on) => {
  const { host, trace, ui } = await twoAsked($, on)

  await pick(ui, Q1, 0)
  host.brokenCwd = 'the folder is gone'
  await ui.press({ key: 'send' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.toasts).toEqual([expect.stringMatching(/^The tab could not refresh: ./)])
  await ui.unmount()
})

test('answers that cannot be discarded are told to the person, and stay', async ($, on) => {
  let isFull = false

  unwritable(on, 'drafts', () => isFull)

  const { trace, ui } = await twoAsked($, on)

  await pick(ui, Q1, 0)
  isFull = true
  await ui.press({ key: 'discard' })
  expect(trace.toasts).toEqual([expect.stringMatching(/^Your answers were not discarded: .*the disk is full/)])
  expect(await shownText(ui)).toContain('→ --tz')
  await ui.unmount()
})

test('a notice whose Seen cannot be kept leaves the tab and its count, and the person is told', async ($, on) => {
  unwritable(on, 'seen')

  const { trace, ui } = await twoAsked($, on)

  await openItem(ui, NOTICE)
  await ui.press({ key: `seen-${slug(NOTICE)}` })
  expect(trace.toasts).toEqual([expect.stringMatching(/^The notice will come back after a reload: .*the disk is full/)])
  expect(trace.panes.get('workflow-inbox')).toBe('Needs you 2')
  await ui.unmount()

  const again = await openInbox($)

  expect(await titles(again)).toEqual(['Q1 Which flag?', 'Q2 Which port?'])
  await again.unmount()
})
