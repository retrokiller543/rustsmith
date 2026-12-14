import { expect, test } from 'claude-code/testing'

import { register } from '../register'
import { openSeat, wanted } from '../seats'
import { slug } from '../view/inbox'
import { captured, failedNext, FAILURES, fakeEngine } from './engine-kit'
import { NO_FORGE, ROOT, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { asked, fields, mountInbox, mountReader, openItem, titles } from './inbox-kit'
import { openRows } from './reader-kit'
import { closeHooks, seatSession } from './seats-kit'
import { runWork } from './session-kit'

const READER = 'workflow-reader'
const INBOX = 'workflow-inbox'
const SECOND = `q:${ROOT}:Q2`

/** A session in which two questions are asked; what the host kept. */
async function askedTwo($: TestEngine, on: TestOn, host: Partial<Host> = {}): Promise<Trace> {
  return asked($, on, [['Name the flag?', { options: ['--tz', '--zone'] }], ['Name the port?']], { commands: NO_FORGE, ...host })
}

test('`/work inbox full` opens the tabs docked and the Reader as a full seat the keyboard goes to', async ($, on) => {
  const trace = await askedTwo($, on)

  trace.opens.length = 0

  const text = await runWork($, 'inbox full')

  expect(text).toBe('Needs you opened as a full seat.')
  expect(trace.opens.map(({ id }) => id)).toEqual(['workflow-inbox', 'workflow-work', 'workflow-review', 'workflow-tasks', READER])
  expect(trace.opens.at(-1)).toEqual({ id: READER, title: 'Needs you', focus: true, placement: 'full', closeOnEscape: true })
  expect(trace.opens.slice(0, 4)).toEqual([{ id: INBOX, title: 'Needs you 2' }, { id: 'workflow-work', title: 'Work' }, { id: 'workflow-review', title: 'Review' }, { id: 'workflow-tasks', title: 'Tasks' }])
})

test('the Reader opened from the docked tab lists its items, with the same one open', async ($, on) => {
  await askedTwo($, on)

  const docked = await mountInbox($)

  await openItem(docked, SECOND)
  await docked.unmount()
  await runWork($, 'inbox full')

  const reader = await mountReader($)

  expect(await titles(reader)).toEqual(['Q1 Name the flag?', 'Q2 Name the port?'])
  expect(await openRows(reader)).toEqual(['▸ ? Q2 Name the port?'])
  expect(await fields(reader)).toEqual([`answer-${slug(SECOND)}`])
  await reader.unmount()
})

test('Escape leaves the Reader for the docked tab, and the seat is the dock again, with the focus left as it was', async () => {
  const { closedBy, handed, opens, writes } = seatSession({ stored: { seat: 'reader', focus: SECOND } })

  await closedBy('person')
  expect(handed).toHaveLength(1)
  expect(opens).toEqual([{ id: INBOX, title: 'Needs you', focus: true }])
  expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
})

for (const kind of ['plugin', 'unload']) {
  test(`a close by ${kind} leaves the seat as the dock and takes the keyboard to no tab`, async () => {
    const { closedBy, handed, opens, writes } = seatSession({ stored: { seat: 'reader' } })

    await closedBy(kind)
    expect(handed).toHaveLength(1)
    expect(opens).toEqual([])
    expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
  })
}

test('the tab the person closed stays closed when the Reader is left', async () => {
  const { closedBy, opens, writes } = seatSession({ stored: { seat: 'reader' }, listed: [] })

  await closedBy('person')
  expect(opens).toEqual([])
  expect(writes).toEqual([{ key: 'seat', value: 'dock' }])
})

test('a Reader left with a tab that is not one of ours stored goes back to Needs you', async () => {
  const { closedBy, opens } = seatSession({ stored: { seat: 'reader', seatFrom: 'workflow-elsewhere' } })

  await closedBy('person')
  expect(opens).toEqual([{ id: INBOX, title: 'Needs you', focus: true }])
})

test('a Reader whose tab cannot be shown tells the person, and is closed all the same', async () => {
  const { $, closedBy, handed, toasts } = seatSession({ stored: { seat: 'reader' } })

  $.ui.panes = async () => Promise.reject(new Error('no panes here'))
  await closedBy('person')
  expect(handed).toHaveLength(1)
  expect(toasts).toEqual(['The tab you came from could not be shown: no panes here'])
})

test('a Reader whose tab the engine does not place tells the person why', async () => {
  const { closedBy, handed, opens, toasts } = seatSession({ stored: { seat: 'reader' }, undocked: 'the terminal is too narrow' })

  await closedBy('person')
  expect(handed).toHaveLength(1)
  expect(opens.map(({ id }) => id)).toEqual([INBOX])
  expect(toasts).toEqual(['The tab you came from could not be shown: the terminal is too narrow'])
})

for (const [what, message, told] of FAILURES) {
  test(`a close hook ${what} tells the person, and the close goes on`, async () => {
    const { $, toasts } = seatSession()
    const { failed } = closeHooks()
    const handed: unknown[] = []

    await failed($, 'close', failedNext(handed, message, true))
    expect(toasts).toEqual([`The tab you came from could not be shown: ${told}`])
    expect(handed).toEqual(['close'])
  })

  test(`a \`/work\` ${what} says so`, async () => {
    const { failed } = captured(on => register(on, undefined as never), 'command.run')

    expect(await failed(seatSession().$, 'run', failedNext([], message, false))).toEqual({ text: `/work failed: ${told}` })
  })
}

test('a seat is remembered only once the engine placed it', async () => {
  const placed = seatSession()
  const unplaced = seatSession({ unplaced: 'no window' })

  expect(await openSeat(placed.$, 'reader', INBOX)).toEqual({ isPlaced: true })
  expect(placed.writes).toEqual([{ key: 'seat', value: 'reader' }, { key: 'seatFrom', value: INBOX }])
  expect(await openSeat(unplaced.$, 'reader', INBOX)).toEqual({ isPlaced: false, reason: 'no window' })
  expect(unplaced.writes).toEqual([])
})

test('a Reader that was not placed is closed, so it does not appear later on its own', async () => {
  const unplaced = seatSession({ unplaced: 'no window' })
  const placed = seatSession()

  await openSeat(unplaced.$, 'reader', INBOX)
  await openSeat(placed.$, 'reader', INBOX)
  expect(unplaced.closes).toEqual([READER])
  expect(placed.closes).toEqual([])
  expect(unplaced.opens).toHaveLength(1)
})

test('a Reader that was not placed and cannot be closed says both, with the engine\'s reason first', async () => {
  const { $ } = seatSession({ unplaced: 'no window', brokenClose: 'pane is held' })

  expect(await openSeat($, 'reader', INBOX)).toEqual({ isPlaced: false, reason: 'no window (it could not be closed either: pane is held)' })
})

test('a Reader that was not placed says why, and the docked tab takes its place', async ($, on) => {
  const trace = await askedTwo($, on, { unplacedFull: 'no window to seat it in' })

  trace.opens.length = 0

  const text = await runWork($, 'inbox full')

  expect(text).toBe('Needs you was not opened as a full seat: no window to seat it in. Work sidebar opened on Needs you.')
  expect(trace.panes.has(READER)).toBe(false)
  expect(trace.opens.at(-1)).toEqual({ id: INBOX, title: 'Needs you 2', focus: true })
  trace.opens.length = 0
  await runWork($, '')
  expect(trace.opens.at(-1)?.id).toBe('workflow-work')
})

test('`/work` alone opens the Reader again while it was the last seat, and the docked tab named opens the dock', async ($, on) => {
  const trace = await askedTwo($, on)

  await runWork($, 'inbox full')
  trace.opens.length = 0
  expect(await runWork($, '')).toBe('Needs you opened as a full seat.')
  expect(trace.opens.at(-1)?.id).toBe(READER)
  expect(await runWork($, 'inbox')).toBe('Work sidebar opened on Needs you.')
  trace.opens.length = 0
  await runWork($, '')
  expect(trace.opens.at(-1)?.id).toBe('workflow-work')
})

for (const [what, held] of [['that no version wrote', 'wide'], ['of another shape', 7], ['named like a property of every object', 'constructor'], ['missing', undefined]] as const) {
  test(`a stored seat ${what} is the dock`, async ($, on) => {
    stateHolds(on, 'seat', held)

    const trace = await askedTwo($, on)

    trace.opens.length = 0
    expect(await runWork($, '')).toBe('Work sidebar opened on Work.')
    expect(trace.opens.map(({ id }) => id)).toEqual(['workflow-inbox', 'workflow-work', 'workflow-review', 'workflow-tasks', 'workflow-work'])
  })
}

for (const args of ['inbox full now', 'work full', 'full', 'inbox wide', 'constructor']) {
  test(`\`/work ${args}\` opens nothing and says how to use it`, async ($, on) => {
    const trace = await askedTwo($, on)

    trace.opens.length = 0
    expect(await runWork($, args)).toBe('Usage: /work [inbox | work | review | tasks | inbox full | wide | setup]')
    expect(trace.opens).toEqual([])
  })
}

test('a last seat that cannot be read is told to the person, and the dock opens on Work', async () => {
  const { $, toasts } = fakeEngine({ brokenState: 'state is locked' })
  const asked = await wanted($, '')

  expect(asked?.seat).toBe('dock')
  expect(toasts).toEqual(['The last seat could not be read: state is locked'])
})
