import { expect, test } from 'claude-code/testing'

import { sha256, startSession } from './session-kit'
import { FAILING, gate, GATE, host, REVIEW, review } from './gate-flow-kit'
import { ask, openInbox, shownText, titles } from './inbox-kit'
import { keptGate } from './gate-kit'
import { gateFile } from './open-pr-kit'
import { TREE, type TestEngine } from './fixtures'

const BLOCKED = 'Gate blocked on feat/42-tz'
const NOTICE = `feat/42-tz: ${BLOCKED}`
const [FAILED] = FAILING

/** A started session whose worktree has a review with one failing finding; its fingerprint, for reviews written later. */
async function started($: TestEngine, on: Parameters<typeof host>[0]) {
  const print = await sha256('diff')
  const trace = host(on, { [REVIEW]: review('abc', [{ ...FAILED }], print) })

  await startSession($)

  return trace
}

/** Opens the gate, fixes nothing and closes it: blocked, with row F1 still open. */
async function block($: TestEngine) {
  await gate($, { action: 'open' })
  await gate($, { action: 'fixing' })
  await gate($, { action: 'verify' })
  await gate($, { action: 'close' })
}

async function shown($: TestEngine) {
  const ui = await openInbox($)
  const result = { titles: await titles(ui), text: await shownText(ui) }

  await ui.unmount()

  return result
}

test('a gate that closes blocked puts one item under Notifications and notifies once', async ($, on) => {
  const trace = await started($, on)

  await block($)
  expect(trace.notifications).toEqual([NOTICE])

  const tab = await shown($)

  expect(tab.titles).toEqual([BLOCKED])
  expect(tab.text).toContain('Notifications (1)')
  expect(tab.text).toContain('F1 GENERAL-2 src/tz.rs:88 error from flush() discarded')
  expect(trace.notifications).toEqual([NOTICE])
})

test('a reload of the mod neither adds a second item nor notifies again', async ($, on) => {
  const trace = await started($, on)

  await block($)
  await startSession($)

  expect((await shown($)).titles).toEqual([BLOCKED])
  expect(trace.notifications).toEqual([NOTICE])
})

test('a gate that closes pass puts nothing in Needs you', async ($, on) => {
  const trace = await started($, on)

  await gate($, { action: 'open' })
  await gate($, { action: 'fixing' })
  trace.files.set(REVIEW, review('abc', [{ id: 'GENERAL-2', status: 'pass' }], await sha256('diff')))
  await gate($, { action: 'verify' })
  await gate($, { action: 'close' })

  expect((await shown($)).titles).toEqual([])
  expect(trace.notifications).toEqual([])
})

test('opening the gate again takes the item away', async ($, on) => {
  await started($, on)
  await block($)
  await gate($, { action: 'open' })

  expect((await shown($)).titles).toEqual([])
})

test('Let the agent decide leaves a blocked gate alone', async ($, on) => {
  const trace = await started($, on)

  await block($)

  const ui = await openInbox($)

  expect((await ui.findAll({ type: 'Button' })).map(button => button.props.label)).not.toContain('Let the agent decide all 1')
  await ui.unmount()
  expect(trace.prompts).toEqual([])
})

test('the tab lists Decisions, then Questions, then Notifications', async ($, on) => {
  const trace = await started($, on)

  await block($)
  trace.files.set(REVIEW, review('abc', FAILING, await sha256('diff')))
  await ask($, 'Which flag?', { worktree: TREE })

  const ui = await openInbox($)
  const headings = (await shownText(ui)).split('\n').filter(line => /^(Decisions|Questions|Notifications) \(/.test(line))

  await ui.unmount()
  expect(headings).toEqual(['Decisions (1)', 'Questions (1)', 'Notifications (1)'])
})

test('a blocked gate.json the gate tool did not write gives no item', async ($, on) => {
  const text = await gateFile({ state: 'blocked', rows: [] })
  const trace = host(on, { [GATE]: text })

  await startSession($)
  expect((await shown($)).titles).toEqual([])

  for (const [key, value] of Object.entries(await keptGate(text))) trace.store.set(key, value)

  await startSession($)
  expect((await shown($)).titles).toEqual([BLOCKED])
})
