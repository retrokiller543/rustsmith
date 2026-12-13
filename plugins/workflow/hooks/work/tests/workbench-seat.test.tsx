import { expect, test } from 'claude-code/testing'

import { openSeat } from '../seats'
import { fakeHost, NO_FORGE, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { ask } from './inbox-kit'
import { seatSession } from './seats-kit'
import { runWork, startSession } from './session-kit'

const WORKBENCH = 'workflow-workbench'
const READER = 'workflow-reader'
const INBOX = 'workflow-inbox'
const REVIEW = 'workflow-review'
const OPENS_WORKBENCH = { id: WORKBENCH, title: 'Workbench', focus: true, placement: 'full', closeOnEscape: true }

/** A session in which a question is asked; what the host kept. */
async function asked($: TestEngine, on: TestOn, host: Partial<Host> = {}): Promise<Trace> {
  const trace = fakeHost(on, { commands: NO_FORGE, ...host })

  await startSession($)
  await ask($, 'Name the flag?')

  return trace
}

test('`/work wide` opens the tabs docked and the Workbench as a full seat the keyboard goes to', async ($, on) => {
  const trace = await asked($, on)

  trace.opens.length = 0

  expect(await runWork($, 'wide')).toBe('Workbench opened as a full seat.')
  expect(trace.opens.map(({ id }) => id)).toEqual([INBOX, 'workflow-work', REVIEW, 'workflow-tasks', WORKBENCH])
  expect(trace.opens.at(-1)).toEqual(OPENS_WORKBENCH)
})

test('`/work` alone opens the Workbench again while it was the last seat, from the tab it came from', async ($, on) => {
  const trace = await asked($, on)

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
  const trace = await asked($, on, { unplacedFull: 'no window to seat it in' })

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

test('a Workbench that the Reader took the place of is closed without the seat leaving the Reader', async () => {
  const { closedBy, opens, writes } = seatSession({ stored: { seat: 'reader' } })

  await closedBy('plugin', WORKBENCH)
  expect(opens).toEqual([])
  expect(writes).toEqual([])
})

test('the Reader opened from the Workbench takes its place, and remembers to go back to it', async () => {
  const { $, closes, opens, writes } = seatSession({ stored: { seat: 'workbench', seatFrom: REVIEW } })

  expect(await openSeat($, 'reader', INBOX, 'workbench')).toEqual({ isPlaced: true })
  expect(opens.map(({ id }) => id)).toEqual([READER])
  expect(closes).toEqual([WORKBENCH])
  expect(writes).toEqual([{ key: 'seat', value: 'reader' }, { key: 'seatFrom', value: INBOX }, { key: 'seatBack', value: 'workbench' }])
})

test('a Reader that was not placed leaves the Workbench open', async () => {
  const { $, closes } = seatSession({ unplaced: 'no window' })

  expect(await openSeat($, 'reader', INBOX, 'workbench')).toEqual({ isPlaced: false, reason: 'no window' })
  expect(closes).toEqual([READER])
})

test('Escape in the Reader that came from the Workbench goes back to the Workbench', async () => {
  const { closedBy, opens, writes } = seatSession({ stored: { seat: 'reader', seatFrom: REVIEW, seatBack: 'workbench' } })

  await closedBy('person')
  expect(opens).toEqual([OPENS_WORKBENCH])
  expect(writes).toEqual([{ key: 'seat', value: 'workbench' }, { key: 'seatFrom', value: REVIEW }, { key: 'seatBack', value: 'dock' }])
})

test('Escape in the Reader that came from the Workbench goes to the docked tab when the Workbench is not placed', async () => {
  const { closedBy, closes, opens } = seatSession({ stored: { seat: 'reader', seatFrom: REVIEW, seatBack: 'workbench' }, unplaced: 'no window', listed: [REVIEW] })

  await closedBy('person')
  expect(opens.map(({ id }) => id)).toEqual([WORKBENCH, REVIEW])
  expect(closes).toEqual([WORKBENCH])
})

test('a Reader that came from the dock goes back to the dock, whatever seat it followed', async () => {
  const { closedBy, opens } = seatSession({ stored: { seat: 'reader', seatBack: 'dock' } })

  await closedBy('person')
  expect(opens).toEqual([{ id: INBOX, title: 'Needs you', focus: true }])
})

for (const kind of ['plugin', 'unload']) {
  test(`a Reader that came from the Workbench and was closed by ${kind} leaves the seat as the dock`, async () => {
    const { closedBy, opens, writes } = seatSession({ stored: { seat: 'reader', seatBack: 'workbench' } })

    await closedBy(kind)
    expect(opens).toEqual([])
    expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
  })
}

test('a stored way back that no version wrote leads to the dock', async () => {
  const { closedBy, opens } = seatSession({ stored: { seat: 'reader', seatBack: 'elsewhere' } })

  await closedBy('person')
  expect(opens.map(({ id }) => id)).toEqual([INBOX])
})

for (const args of ['wide now', 'wide full', 'inbox wide']) {
  test(`\`/work ${args}\` opens nothing and says how to use it`, async ($, on) => {
    const trace = await asked($, on)

    trace.opens.length = 0
    expect(await runWork($, args)).toMatch(/^Usage: /)
    expect(trace.opens).toEqual([])
  })
}
