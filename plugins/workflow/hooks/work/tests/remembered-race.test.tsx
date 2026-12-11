import { expect, test } from 'claude-code/testing'

import { startSession } from './session-kit'
import { openInbox, pick } from './inbox-kit'
import { DECISIONS, MANUAL, REMEMBERED, reviewHost, STORE_KEY } from './remembered-kit'

const keysIn = (value: unknown) => (value as { decisions: { key: string }[] }).decisions.map(entry => entry.key)

async function answerIgnore($: Parameters<typeof openInbox>[0]) {
  await startSession($)

  const ui = await openInbox($)

  await pick(ui, MANUAL, 1)
  await ui.press({ key: 'send' })
  await ui.unmount()
}

test('a decision another session stored between our read and our write is kept beside ours', async ($, on) => {
  const trace = reviewHost(on, { racedStore: { key: STORE_KEY, value: REMEMBERED } })

  await answerIgnore($)

  expect(keysIn(trace.store.get(STORE_KEY))).toEqual(['review:GENERAL-18:src/sync.rs', 'review:GENERAL-18:src/tz.rs'])
})

test('a decision is not stored, the answer still goes out, and the person is told, when another session wins the write three times', async ($, on) => {
  const trace = reviewHost(on, { racedStore: { key: STORE_KEY, value: REMEMBERED, times: 3 } })

  await answerIgnore($)

  expect(keysIn(trace.store.get(STORE_KEY))).toEqual(['review:GENERAL-18:src/sync.rs'])
  expect(trace.prompts).toHaveLength(1)
  expect(trace.files.has(DECISIONS)).toBe(true)
  expect(trace.toasts).toEqual([
    'Answers could not be kept for other branches: the remembered decisions of /work/app changed under every one of 3 attempts to add to them, so these answers were not kept',
  ])
})

test('a store that cannot be read is reported once, whatever the number of refreshes', async ($, on) => {
  const trace = reviewHost(on, { brokenStore: 'store locked' })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await openInbox($).then(ui => ui.unmount())

  expect(trace.toasts.filter(toast => toast.startsWith('Remembered decisions could not be loaded: '))).toEqual([
    'Remembered decisions could not be loaded: /work/app: workflow: $.store.get: store locked',
  ])
})
