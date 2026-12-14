import { expect, test } from 'claude-code/testing'

import { openSeat, readFrom } from '../seats'
import { NO_FORGE } from './fixtures'
import { asked, openInbox } from './inbox-kit'
import { seatSession } from './seats-kit'
import { runWork } from './session-kit'

const WORKBENCH = 'workflow-workbench'
const READER = 'workflow-reader'
const INBOX = 'workflow-inbox'
const REVIEW = 'workflow-review'
const OPENS_WORKBENCH = { id: WORKBENCH, title: 'Workbench', focus: true, placement: 'full', closeOnEscape: true }

test('`/work wide` opens the tabs docked and the Workbench as a full seat the keyboard goes to', async ($, on) => {
  const trace = await asked($, on, [['Name the flag?']])

  trace.opens.length = 0

  expect(await runWork($, 'wide')).toBe('Workbench opened as a full seat.')
  expect(trace.opens.map(({ id }) => id)).toEqual([INBOX, 'workflow-work', REVIEW, 'workflow-tasks', WORKBENCH])
  expect(trace.opens.at(-1)).toEqual(OPENS_WORKBENCH)
})

test('`/work` alone opens the Workbench again while it was the last seat, from the tab it came from', async ($, on) => {
  const trace = await asked($, on, [['Name the flag?']])

  await runWork($, 'wide')
  trace.opens.length = 0
  expect(await runWork($, '')).toBe('Workbench opened as a full seat.')
  expect(trace.opens.at(-1)).toEqual(OPENS_WORKBENCH)
  await runWork($, 'inbox')
  trace.opens.length = 0
  await runWork($, '')
  expect(trace.opens.at(-1)?.id).toBe('workflow-work')
})

test('a Workbench that was not placed says why, and the docked tab takes its place', async ($, on) => {
  const trace = await asked($, on, [['Name the flag?']], { commands: NO_FORGE, unplacedFull: 'no window to seat it in' })

  trace.opens.length = 0
  expect(await runWork($, 'wide')).toBe('Workbench was not opened as a full seat: no window to seat it in. Work sidebar opened on Work.')
  expect(trace.panes.has(WORKBENCH)).toBe(false)
  expect(trace.opens.at(-1)?.id).toBe('workflow-work')
})

test('Escape leaves the Workbench for the docked tab it was opened from, and the seat is the dock again', async () => {
  const { closedBy, handed, opens, writes } = seatSession({ stored: { seat: 'workbench', seatFrom: REVIEW }, listed: [REVIEW] })

  await closedBy('person', WORKBENCH)
  expect(handed).toHaveLength(1)
  expect(opens).toEqual([{ id: REVIEW, title: 'Review', focus: true }])
  expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
})

test('a Workbench closed by the mod, or at an unload, leaves the seat as the dock and takes the keyboard to no tab', async () => {
  for (const kind of ['plugin', 'unload']) {
    const { closedBy, opens, writes } = seatSession({ stored: { seat: 'workbench' } })

    await closedBy(kind, WORKBENCH)
    expect(opens).toEqual([])
    expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
  }
})

test('a full seat that is closed when it is no longer the seat changes nothing', async () => {
  for (const [pane, held] of [[WORKBENCH, 'reader'], [READER, 'workbench'], [READER, 'dock'], [WORKBENCH, 'dock']] as const) {
    const { closedBy, opens, writes } = seatSession({ stored: { seat: held, seatFrom: REVIEW }, listed: [REVIEW] })

    await closedBy('person', pane)
    expect(opens).toEqual([])
    expect(writes).toEqual([])
  }
})

for (const [to, other] of [['reader', WORKBENCH], ['workbench', READER]] as const) {
  test(`opening the ${to} closes the other full seat that is open, after the new one is remembered`, async () => {
    const { $, closes, opens, writes } = seatSession({ listed: [other] })

    expect(await openSeat($, to, REVIEW)).toEqual({ isPlaced: true })
    expect(opens).toHaveLength(1)
    expect(writes).toEqual([{ key: 'seat', value: to }, { key: 'seatFrom', value: REVIEW }])
    expect(closes).toEqual([other])
  })

  test(`opening the ${to} closes no other full seat when none is open`, async () => {
    const { $, closes } = seatSession({ listed: [INBOX] })

    await openSeat($, to, INBOX)
    expect(closes).toEqual([])
  })
}

test('a full seat that cannot be closed behind the one that took its place is told by name, and the new one stays', async () => {
  const { $, held, toasts } = seatSession({ listed: [WORKBENCH], brokenClose: 'pane is held' })

  expect(await openSeat($, 'reader', INBOX)).toEqual({ isPlaced: true })
  expect(toasts).toEqual(['The Workbench could not be closed: pane is held'])
  expect(held.seat).toBe('reader')
})

test('a full seat that was not placed leaves the other one open', async () => {
  const { $, closes } = seatSession({ unplaced: 'no window', listed: [WORKBENCH] })

  expect(await openSeat($, 'reader', INBOX)).toEqual({ isPlaced: false, reason: 'no window' })
  expect(closes).toEqual([READER])
})

test('Escape in the Reader goes to the docked tab it came from, also when it was opened from the Workbench', async () => {
  const { $, closedBy, opens, held } = seatSession({ stored: { seat: 'workbench', seatFrom: REVIEW }, listed: [WORKBENCH, REVIEW] })

  await openSeat($, 'reader', await readFrom($))
  opens.length = 0
  await closedBy('person')
  expect(opens).toEqual([{ id: REVIEW, title: 'Review', focus: true }])
  expect(held.seat).toBe('dock')
})

test('the Workbench opened in place of the Reader closes it, and Escape in the Workbench goes to the docked tab the Reader came from', async () => {
  const { $, closedBy, closes, opens, held } = seatSession({ stored: { seat: 'reader', seatFrom: REVIEW }, listed: [READER, REVIEW] })

  await openSeat($, 'workbench', await readFrom($))
  expect(closes).toEqual([READER])
  expect(held).toMatchObject({ seat: 'workbench', seatFrom: REVIEW })
  await closedBy('plugin', READER)
  expect(held.seat).toBe('workbench')
  opens.length = 0
  await closedBy('person', WORKBENCH)
  expect(opens).toEqual([{ id: REVIEW, title: 'Review', focus: true }])
})

test('the Reader is titled Needs you whatever docked tab it came from', async () => {
  const { $, opens } = seatSession()

  await openSeat($, 'reader', REVIEW)
  expect(opens).toEqual([{ id: READER, title: 'Needs you', focus: true, placement: 'full', closeOnEscape: true }])
})

test('w in the docked Needs you tab opens the Workbench as a full seat, and the docked tab it came from stays', async ($, on) => {
  const trace = await asked($, on, [['Name the flag?']])
  const ui = await openInbox($, { isFocused: true })

  trace.opens.length = 0
  await ui.press({ key: 'hint-wide' })
  expect(trace.opens).toEqual([{ ...OPENS_WORKBENCH }])
  expect(trace.panes.has(WORKBENCH)).toBe(true)
  await ui.unmount()
})

for (const args of ['wide now', 'wide full', 'inbox wide']) {
  test(`\`/work ${args}\` opens nothing and says how to use it`, async ($, on) => {
    const trace = await asked($, on, [['Name the flag?']])

    trace.opens.length = 0
    expect(await runWork($, args)).toMatch(/^Usage: /)
    expect(trace.opens).toEqual([])
  })
}
