import { expect, test } from 'claude-code/testing'

import { type FullSeat, forgetDrawn, keepEnded, noteDrawn, readDrawn, type Tab, TABS, WORK_PANE } from '../panes'
import { register } from '../register'
import { closeOldPanes, goTo, NotPlacedError, wanted } from '../seats'
import { slug } from '../view/inbox'
import { captured, failedNext, FAILURES, fakeEngine } from './engine-kit'
import { NO_FORGE, ROOT, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { idOf, keyOf, open as question, settled } from './focus-kit'
import { stateHolds } from './inbox-cards-kit'
import { asked, fields, mountInbox, openInbox, openItem, openReader, shownText, titles } from './inbox-kit'
import { fakePanes, whileAsked } from './pane-kit'
import { openRows } from './reader-kit'
import { closeHooks, DOCKS, OPENS, seatSession } from './seats-kit'
import { runWork, tabLabels } from './session-kit'

const SECOND = `q:${ROOT}:Q2`
const TOO_NARROW = 'the terminal is too narrow'

/** The full views, the `/work` arguments that open each, its name in what `/work` answers and the tab it goes back to then. */
const VIEWS: readonly (readonly [FullSeat, string, string, Tab, string])[] = [['reader', 'inbox full', 'Needs you', 'inbox', 'Needs you'], ['workbench', 'wide', 'Workbench', 'work', 'Work']]

/** A session in which two questions are asked; what the host kept. */
async function askedTwo($: TestEngine, on: TestOn, host: Partial<Host> = {}): Promise<Trace> {
  const trace = await asked($, on, [['Name the flag?', { options: ['--tz', '--zone'] }], ['Name the port?']], { commands: NO_FORGE, ...host })

  trace.opens.length = 0

  return trace
}

for (const tab of TABS) {
  test(`\`/work ${tab}\` opens exactly one pane, docked with the keyboard`, async ($, on) => {
    const trace = await askedTwo($, on)

    expect(await runWork($, tab)).toMatch(/^Work sidebar opened on /)
    expect(trace.opens).toEqual([{ ...DOCKS, placement: undefined, closeOnEscape: undefined }])
    expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
  })
}

for (const [seat, args, name, tab, tabName] of VIEWS) {
  test(`\`/work ${args}\` opens that one pane as the ${seat}, and \`/work\` alone opens it again until a tab is named`, async ($, on) => {
    const trace = await askedTwo($, on)

    expect(await runWork($, args)).toBe(`${name} opened as a full view.`)
    expect(trace.opens).toEqual([OPENS[seat]])
    expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
    expect(await runWork($, '')).toBe(`${name} opened as a full view.`)
    expect(trace.opens.at(-1)).toEqual(OPENS[seat])
    await runWork($, 'inbox')
    expect(await runWork($, '')).toBe('Work sidebar opened on Work.')
  })

  test(`a ${seat} that was not placed says why, and the docked tab takes its place`, async ($, on) => {
    const trace = await askedTwo($, on, { unplacedFull: 'no window to seat it in' })

    expect(await runWork($, args)).toBe(`${name} was not opened as a full view: no window to seat it in. Work sidebar opened on ${tabName}.`)
    expect(trace.opens).toMatchObject([OPENS[seat], DOCKS])
    expect(await runWork($, '')).toBe('Work sidebar opened on Work.')
  })

  for (const from of TABS) {
    test(`Escape in the ${seat} docks the pane on the ${from} tab it came from, with the keyboard, and does not close it`, async () => {
      const { closedBy, handed, held, opens, panes } = seatSession({ stored: { seat, tab: from, focus: SECOND } })

      expect(await closedBy('person')).toEqual({ value: undefined })
      expect(handed).toEqual([])
      expect(opens).toEqual([DOCKS])
      expect(panes.seated).toEqual({ id: WORK_PANE, isFull: false })
      expect(held).toMatchObject({ seat: 'dock', tab: from, focus: SECOND })
    })
  }

  test(`a second Escape, in the dock, is handed on and opens nothing`, async () => {
    const { closedBy, handed, opens } = seatSession({ stored: { seat, tab } })

    await closedBy('person')
    opens.length = 0
    await closedBy('person')
    expect(handed).toHaveLength(1)
    expect(opens).toEqual([])
  })

  test(`Escape in a ${seat} that the engine ended, and whose pane returned inline, is handed on as for a docked pane`, async () => {
    const { closedBy, handed, opens } = seatSession({ stored: { seat, tab } })

    noteDrawn('full')
    noteDrawn('inline')
    await closedBy('person')
    forgetDrawn()
    expect(handed).toHaveLength(1)
    expect(opens).toEqual([])
  })

  test(`a ${seat} whose dock the engine does not place tells the person why, and is closed`, async () => {
    const { closedBy, handed, held, toasts } = seatSession({ stored: { seat, tab }, undocked: TOO_NARROW })

    await closedBy('person')
    expect(handed).toHaveLength(1)
    expect(held).toMatchObject({ seat: 'dock', tab })
    expect(toasts).toEqual([`The tab you came from could not be shown: ${TOO_NARROW}`])
  })

  for (const kind of ['plugin', 'unload']) {
    test(`a close of the ${seat} by ${kind} goes on, and leaves the seat as the dock`, async () => {
      const { closedBy, handed, held, opens } = seatSession({ stored: { seat, tab: 'tasks' } })

      await closedBy(kind)
      expect(handed).toHaveLength(1)
      expect(opens).toEqual([])
      expect(held).toMatchObject({ seat: 'dock', tab: 'tasks' })
    })
  }

  test(`a ${seat} that a dialog docked is closed by a close, since the tab is what is drawn`, async () => {
    const { closedBy, handed, opens } = seatSession({ stored: { seat, tab } })

    noteDrawn('dock')
    await closedBy('person')
    noteDrawn('inline')
    expect(handed).toHaveLength(1)
    expect(opens).toEqual([])
  })

  test(`a ${seat} that does not open leaves the seat and the tab as they were`, async () => {
    const { $, held, opens } = seatSession({ stored: { seat: 'dock', tab: 'tasks' }, unplaced: 'no window' })

    const refused = goTo($, seat, 'inbox')

    await expect(refused).rejects.toThrow('no window')
    await expect(refused).rejects.toBeInstanceOf(NotPlacedError)
    expect(opens).toEqual([OPENS[seat]])
    expect(held).toMatchObject({ seat: 'dock', tab: 'tasks' })
  })
}

test('the Reader opened from the Workbench goes back to the tab the Workbench came from', async () => {
  const { $, closedBy, held, opens } = seatSession({ stored: { seat: 'workbench', tab: 'review' } })

  await goTo($, 'reader')
  expect(opens).toEqual([OPENS.reader])
  await closedBy('person')
  expect(held).toMatchObject({ seat: 'dock', tab: 'review' })
})

test('a view that takes the place of another is drawn from its start, and Needs you with the open card in the window', async () => {
  const stored = { focus: keyOf('Q2'), questions: { next: 3, open: [question('Q1'), question('Q2')] } }
  const toWork = seatSession({ stored })
  const toInbox = seatSession({ stored })

  await goTo(toWork.$, 'dock', 'work')
  await goTo(toInbox.$, 'dock', 'inbox')
  await settled()
  expect([toWork.scrolls, toWork.rings]).toEqual([[{ in: WORK_PANE, to: 'start' }], []])
  expect([toInbox.scrolls, toInbox.rings]).toEqual([[], [`open-${idOf('Q2')}`]])
})

test('the Reader opened from the docked tab lists its items, with the same one open, and the tab has it open after', async ($, on) => {
  await askedTwo($, on)

  const docked = await openInbox($)

  await openItem(docked, SECOND)
  await docked.unmount()

  const reader = await openReader($)

  expect(await titles(reader)).toEqual(['Q1 Name the flag?', 'Q2 Name the port?'])
  expect(await openRows(reader)).toEqual(['▸ ? Q2 Name the port?'])
  expect(await fields(reader)).toEqual([`answer-${slug(SECOND)}`])
  await reader.press({ key: 'hint-f' })
  await reader.unmount()

  const again = await mountInbox($)

  expect(await fields(again)).toEqual([`answer-${slug(SECOND)}`])
  await again.unmount()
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

for (const [what, seat, tab] of [['that no version wrote', 'wide', 'plans'], ['of another shape', 7, { id: 'inbox' }], ['named like a property of every object', 'constructor', 'constructor'], ['missing', undefined, undefined]] as const) {
  test(`a stored seat ${what} is the dock`, async ($, on) => {
    stateHolds(on, 'seat', seat)

    const trace = await askedTwo($, on)

    expect(await runWork($, '')).toBe('Work sidebar opened on Work.')
    expect(trace.opens).toMatchObject([DOCKS])
  })

  test(`a stored tab ${what} is the Work tab`, async () => {
    const { $ } = fakeEngine({ stored: { seat: 'workbench', tab } })

    expect(await wanted($, '')).toEqual({ seat: 'workbench', tab: 'work' })
  })
}

for (const args of ['inbox full now', 'work full', 'full', 'wide now', 'wide full', 'inbox wide', 'constructor']) {
  test(`\`/work ${args}\` opens nothing and says how to use it`, async ($, on) => {
    const trace = await askedTwo($, on)

    expect(await runWork($, args)).toBe('Usage: /work [work | inbox | tasks | review | inbox full | wide | attach <name | none> | setup]')
    expect(trace.opens).toEqual([])
  })
}

test('a last place that cannot be read is told to the person, and the dock opens all the same', async () => {
  const { $, opens, toasts } = fakeEngine({ brokenState: 'state is locked' })

  expect(await wanted($, '')).toEqual({ seat: 'dock', tab: 'work' })
  expect(toasts).toEqual(['The last tab could not be read: state is locked'])
  await goTo($, 'dock', 'work')
  expect(opens).toEqual([DOCKS])
  await expect(goTo($, 'reader')).rejects.toThrow('state is locked')
})

test('`/work` closes the panes an earlier version left open', async ($, on) => {
  const trace = await askedTwo($, on)

  for (const id of ['workflow-inbox', 'workflow-review', 'workflow-workbench']) trace.panes.open({ id, title: id })

  await runWork($, 'tasks')
  expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
})

test('`/work` opens its pane although the open ones cannot be listed, and says so', async ($, on) => {
  const trace = await askedTwo($, on, { brokenPanes: 'no panes here' })

  expect(await runWork($, 'work')).toBe('Work sidebar opened on Work.')
  expect(trace.toasts).toContainEqual(expect.stringMatching(/^A pane of an earlier version could not be closed: .*no panes here/))
})

test('the engine of the tests docks a pane that asks for the whole window when no press or command is running, as Claude Code does', async () => {
  const panes = fakePanes(() => ({}))
  const full = { id: 'tab', focus: true, placement: 'full' } as const

  expect(panes.open(full)).toEqual({ isPlaced: true })
  expect(panes.seated).toEqual({ id: 'tab', isFull: false })
  await whileAsked(async () => panes.open(full))
  expect(panes.seated).toEqual({ id: 'tab', isFull: true })
  panes.open(full)
  expect(panes.seated).toEqual({ id: 'tab', isFull: true })
})

test('the engine of the tests hides another pane that asks for the whole window, as Claude Code does', async () => {
  const panes = fakePanes(() => ({}))

  panes.open({ id: 'tab', focus: true })
  expect(panes.open({ id: 'reader', focus: true, placement: 'full' })).toEqual({ isPlaced: true })
  expect(panes.list()).toMatchObject([{ id: 'tab', isShown: true, isFocused: true }, { id: 'reader', isShown: false, isFocused: false, isPlaced: true }])
  await whileAsked(async () => panes.open({ id: 'tab', focus: true, placement: 'full' }))
  expect(panes.seated).toEqual({ id: 'tab', isFull: true })
})

test('an old pane that cannot be closed is told to the person, and the others are still closed', async () => {
  const { $, closes, toasts } = seatSession({ listed: [WORK_PANE, 'workflow-inbox', 'workflow-review'], brokenClose: 'it is held' })

  await closeOldPanes($)
  expect(closes).toEqual(['workflow-inbox', 'workflow-review'])
  expect(toasts).toEqual(Array(2).fill(expect.stringMatching(/^A pane of an earlier version could not be closed: .*it is held/)))
})

test('a dock whose place cannot be kept is told to the person, and is opened all the same', async () => {
  const { $, opens, toasts } = seatSession({ brokenWrite: 'state is read-only' })

  await goTo($, 'dock', 'tasks')
  expect(opens).toEqual([DOCKS])
  expect(toasts).toEqual([expect.stringMatching(/^That a full view ended could not be forgotten: .*state is read-only/), expect.stringMatching(/^The tab could not be kept: .*state is read-only/)])
})

for (const [seat] of VIEWS) {
  test(`a ${seat} that is refused, with the old place that cannot be put back, is told to the person`, async () => {
    const { $, toasts } = seatSession({ stored: { seat: 'dock', tab: 'tasks' }, brokenWrite: 'state is read-only' })

    await expect(goTo($, seat)).rejects.toThrow('state is read-only')
    expect(toasts).toContainEqual(expect.stringMatching(/^The last tab could not be kept: .*state is read-only/))
  })

  test(`a ${seat} that is refused after the engine ended the full view leaves the tab, not the full view, as the place`, async () => {
    const { $, held } = seatSession({ stored: { seat, tab: 'review' }, unplaced: 'no window' })

    noteDrawn('full')
    noteDrawn('inline')
    await expect(goTo($, seat === 'reader' ? 'workbench' : 'reader')).rejects.toThrow('no window')
    forgetDrawn()
    expect(held).toMatchObject({ seat: 'dock', tab: 'review' })
  })
}

test('a pane whose place cannot be read draws the tab bar with the Work tab and the reason', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'seat' } as object, () => ({ deny: 'seat is locked' }))
  await askedTwo($, on)
  await runWork($, 'tasks')

  const ui = await mountInbox($, { columns: 60, isFocused: true })

  expect(await tabLabels(ui)).toHaveLength(4)
  expect(await shownText(ui)).toContain('The last tab could not be read: ')
  expect(await shownText(ui)).toContain('seat is locked')
  await ui.unmount()
})

for (const [seat] of VIEWS) {
  test(`the ${seat} that the engine ended is still drawn as its tab after the plugin reloads`, async () => {
    const { $ } = seatSession({ stored: { seat, tab: 'review' } })
    const afterDrawing = { ...$, clock: { after: (_: number, run: () => void) => void run() } } as unknown as typeof $

    noteDrawn('full')
    keepEnded(afterDrawing)
    await settled()
    forgetDrawn()
    noteDrawn('inline')
    expect(await readDrawn($)).toEqual({ seat: 'dock', tab: 'review' })
    await goTo($, 'dock')
    expect(await readDrawn($)).toEqual({ seat: 'dock', tab: 'review' })
    await goTo($, seat)
    noteDrawn('inline')
    expect(await readDrawn($)).toEqual({ seat, tab: 'review' })
    forgetDrawn()
  })
}

test('a full view that the engine ended is kept as ended again after the first write of it was refused', async () => {
  const { $, writes } = seatSession()
  const refused = { count: 0 }
  const refusing = {
    ...$,
    clock: { after: (_: number, run: () => void) => void run() },
    state: {
      ...$.state,
      set: (...args: Parameters<typeof $.state.set>) => (refused.count++ === 0 ? Promise.reject(new Error('the state is full')) : $.state.set(...args)),
    },
  } as unknown as typeof $

  noteDrawn('full')
  keepEnded(refusing)
  await settled()
  expect(writes).toEqual([])
  keepEnded(refusing)
  await settled()
  expect(writes).toEqual([{ key: 'ended', value: true }])
  forgetDrawn()
})

for (const [seat, , , tab] of VIEWS) {
  test(`Escape in a ${seat} that the engine redraws inline while the close still reads state is refused, and docks the pane on the ${tab} tab`, async () => {
    const { $, handed, held, opens } = seatSession({ stored: { seat, tab } })
    const redrawing = { ...$, state: { ...$.state, get: (...args: Parameters<typeof $.state.get>) => (noteDrawn('inline'), $.state.get(...args)) } } as unknown as typeof $

    noteDrawn('full')
    const { hook } = closeHooks()

    expect(await hook(redrawing, { id: WORK_PANE, origin: { kind: 'person' } }, async e => void handed.push(e))).toEqual({ value: undefined })
    forgetDrawn()
    expect(handed).toEqual([])
    expect(opens).toEqual([DOCKS])
    expect(held).toMatchObject({ seat: 'dock', tab })
  })
}
