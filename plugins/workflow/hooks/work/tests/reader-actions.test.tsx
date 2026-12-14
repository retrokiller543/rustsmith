import { expect, test } from 'claude-code/testing'

import { actionsOn, drawNeedsYou } from '../inbox/pane'
import { type NeedsYouView, WORK_PANE } from '../panes'
import { collectInbox } from '../inbox/collect'
import { shownItems } from '../view/inbox'
import type { Shown } from '../view/inbox-card'
import { storedText } from '../view/reading'
import { type EngineSetup, failedNext, FAILURES } from './engine-kit'
import { NO_FORGE, PANE, ROOT } from './fixtures'
import { focusHooks, focusSession, idOf, keyOf, open as question, READY, settled } from './focus-kit'
import { stateHolds } from './inbox-cards-kit'
import { askedFlags, askedTab, FULL, hotkeys, listed, markdown, mountInbox, openReader, moveRing, shownText } from './inbox-kit'
import { whileAsked } from './pane-kit'
import { openRows } from './reader-kit'

const START = { in: WORK_PANE, to: 'start' }
const READER = { tab: 'inbox', seat: 'reader' }

/** The controls of a view on a question that is open and on a plan, over an engine that refuses what `refusals` says. */
function controls(view: NeedsYouView, refusals: EngineSetup = {}) {
  const session = focusSession(['Q1', 'Q2'], { focus: keyOf('Q1') }, refusals)
  const [first, second] = collectInbox({ next: 3, open: [question('Q1'), question('Q2')] })
  const shown = shownItems([first, { ...second, approves: READY, body: READY.text }] as Parameters<typeof shownItems>[0], [])
  const [asked, plan] = shown as [Shown, Shown]

  return { ...session, actions: actionsOn(session.$, view, shown, asked), asked, plan }
}

test('Read opens the Reader on the item, at its start', async () => {
  const { actions, held, opens, panes, plan, scrolls, toasts } = controls('inbox')

  await whileAsked(() => actions.read(plan))
  await settled()
  expect(panes.seated).toEqual({ id: WORK_PANE, isFull: true })
  expect(opens).toEqual([{ id: WORK_PANE, title: 'Needs you', focus: true, placement: 'full', closeOnEscape: true }])
  expect(scrolls).toEqual([START])
  expect(held.focus).toBe(plan.card)
  expect(held.expanded).toBeUndefined()
  expect(toasts).toEqual([])
})

test('a Reader that does not open says why, and the text of the plan unfolds in its card', async () => {
  const { actions, asked, held, opens, plan, scrolls, toasts } = controls('inbox', { unplaced: 'no window' })

  actions.read(plan)
  await settled()
  expect(toasts).toEqual(['The Reader was not opened: no window'])
  expect(held.expanded).toEqual([plan.card])
  actions.read(plan)
  await settled()
  expect(held.expanded).toEqual([plan.card])
  actions.read(asked)
  await settled()
  expect(held.expanded).toEqual([plan.card])
  expect(opens.map(({ id }) => id)).toEqual([WORK_PANE, WORK_PANE, WORK_PANE])
  expect(scrolls).toEqual([])
})

test('in the Reader another item, part or view is read from its start, with the ring on the title', async () => {
  const { actions, asked, plan, rings, scrolls } = controls('reader')

  for (const act of [() => actions.move(1), () => actions.turn(plan, 1), () => actions.source(plan), () => actions.open(asked)]) {
    act()
    await settled()
    expect(scrolls.splice(0)).toEqual([START])
  }

  expect(rings).toEqual([`open-${plan.id}`, `open-${asked.id}`])
  actions.choose(asked, '--tz')
  await settled()
  expect(scrolls).toEqual([])
})

test('n in the Reader puts the ring on the note of the open item', async () => {
  const { actions, asked, rings } = controls('reader')

  actions.write()
  await settled()
  expect(rings).toEqual([`answer-${asked.id}`])
})

test('the docked tab stays where it is when an item is opened or turned', async () => {
  const { actions, plan, scrolls } = controls('inbox')

  for (const act of [() => actions.open(plan), () => actions.turn(plan, 1), () => actions.source(plan)]) {
    act()
    await settled()
  }

  expect(scrolls).toEqual([])
})

test('a heading is gone to in its part, and one the window does not reach says why', async () => {
  const goal = { title: 'End', part: 2, key: 'at-x-4' }
  const reached = controls('reader')
  const refused = controls('reader', { unscrolled: 'nothing scrolls' })

  for (const { actions, plan } of [reached, refused]) actions.jump(plan, goal)

  await settled()
  expect(reached.held.parts).toEqual({ [reached.plan.card]: 2 })
  expect(reached.scrolls).toEqual([{ in: WORK_PANE, to: { key: 'at-x-4' }, block: 'start' }])
  expect(reached.toasts).toEqual([])
  expect(refused.toasts).toEqual(['The heading could not be shown: nothing scrolls'])
})

test('the ring opens the item it moves to in the Reader too, which starts at the top of it once', async () => {
  const { focused, held, moveTo, scrolls } = focusSession(['Q1', 'Q2'], READER)

  await moveTo(`open-${idOf('Q2')}`)
  await moveTo(`jump-${idOf('Q2')}-3`)
  await moveTo(`source-${idOf('Q2')}`)
  expect(focused()).toEqual([keyOf('Q2')])
  expect(scrolls).toEqual([START])
  held.seat = 'dock'
  await moveTo(`rendered-${idOf('Q1')}`)
  expect(focused()).toEqual([keyOf('Q2'), keyOf('Q1')])
  expect(scrolls).toEqual([START])
})

test('Read pressed where the kept state cannot be read tells the person, and no rejection is left', async () => {
  const { actions, plan, toasts } = controls('workbench', { brokenState: 'state is locked' })

  actions.read(plan)
  await settled()
  expect(toasts).toContain('The Reader was not opened: state is locked')
})

test('a ring that cannot be followed is told to the person, and moves all the same', async () => {
  const { handed, moveTo, toasts } = focusSession(['Q1'], {}, { brokenState: 'state is locked' })

  await moveTo(`open-${idOf('Q1')}`)
  expect(toasts).toEqual(['The card could not be opened: state is locked'])
  expect(handed).toHaveLength(1)
})

for (const [what, message, told] of FAILURES) {
  test(`a focus hook ${what} tells the person and hands the move on`, async () => {
    const { $, toasts } = focusSession()
    const { failed } = focusHooks()
    const handed: unknown[] = []

    await failed($, 'move', failedNext(handed, message, false))
    await failed($, 'move', failedNext(handed, message, true))
    expect(toasts).toEqual([`The card could not be opened: ${told}`])
    expect(handed).toEqual(['move', 'move'])
  })
}

for (const [what, focus, scrolled] of [['is gone goes to the start of the first one left', 'q:gone', [START]], ['is still there stays where it is', keyOf('Q1'), []]] as const) {
  test(`a Reader whose item ${what}`, async () => {
    const { $, held, scrolls } = focusSession(['Q1', 'Q2'], { focus })

    await drawNeedsYou($, { ...PANE, props: { ...PANE.props, placement: 'full' } } as Parameters<typeof drawNeedsYou>[1], { tab: 'inbox', seat: 'reader' }, null)
    await settled()
    expect(held.focus).toBe(keyOf('Q1'))
    expect(scrolls).toEqual(scrolled)
  })
}

test('a Reader whose item is gone opens the first one left', async ($, on) => {
  const store = stateHolds(on, 'focus', 'q:gone')
  const { ui: reader } = await askedFlags($, on, 2, FULL)

  await settled()
  expect(store.kept).toBe(`q:${ROOT}:Q1`)
  await reader.unmount()
})

test('f opens the Reader from the docked tab, and where it does not open the person is told why', async ($, on) => {
  const { trace, ui } = await askedTab($, on, [['Which port?']], { host: { commands: NO_FORGE, unplacedFull: 'no window' }, isFocused: true })

  trace.opens.length = 0
  trace.toasts.length = 0
  await ui.press({ key: 'hint-f' })
  expect(trace.opens).toMatchObject([{ id: WORK_PANE, placement: 'full' }])
  expect(trace.toasts).toEqual(['The Reader was not opened: no window'])
  expect((await listed(ui)).map(({ title }) => title)).toEqual(['Q1 Which port?'])
  await ui.unmount()
})

test('j and k work in the Reader, whose hints are its own', async ($, on) => {
  const { ui: reader } = await askedFlags($, on, 2, FULL)

  expect((await hotkeys(reader)).slice(-6)).toEqual(['j: next', 'k: previous', 'n: note', 'v: source', 'f: dock', 'w: workbench'])
  expect(await shownText(reader)).toContain('esc: leave')
  await reader.press({ key: 'hint-next' })
  expect(await openRows(reader)).toEqual(['▸ ? Q2 Name flag 2?'])
  await reader.press({ key: 'hint-previous' })
  expect(await openRows(reader)).toEqual(['▸ ? Q1 Name flag 1?'])
  await reader.unmount()

  const idle = await openReader($, { isFocused: false })

  expect(await idle.find({ key: 'hint-source' })).toBeUndefined()
  expect(await shownText(idle)).not.toContain('esc: leave')
  await idle.unmount()
})

test('the ring of the person moving along the list of the Reader opens the item it is on', async ($, on) => {
  const { ui: reader } = await askedFlags($, on, 2, FULL)
  const second = (await listed(reader))[1]?.id

  await moveRing($, `open-${second}`)
  expect(await openRows(reader)).toEqual(['▸ ? Q2 Name flag 2?'])
  await reader.unmount()
})

test('the item opened in the Reader is the one open on the tab', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [['Which port?', { context: 'one' }], ['Which zone?', { context: 'two' }]], FULL)

  await reader.press({ key: 'hint-next' })
  await reader.unmount()

  const docked = await mountInbox($)

  expect(await markdown(docked)).toEqual(['two'])
  await docked.unmount()
})

test('a stored text is called approved only while its digest is the one an approval is kept under', () => {
  expect(storedText(READY, 'abc')).toEqual({ line: 'stored text · sha abc · 1 line · approved = stored', isApproved: true })
  expect(storedText(READY, 'def')).toEqual({ line: 'stored text · sha def · 1 line · an approval is for another text, sha abc', isApproved: false })
})
