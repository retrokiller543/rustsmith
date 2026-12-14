import { expect, test } from 'claude-code/testing'

import { TABS, type Tab, WORK_PANE } from '../panes'
import { fakeHost, NO_FORGE, type TestEngine, type TestOn } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { startSession } from './session-kit'

/** The docked panes of before the one pane, and the tab each one stood for. */
const OLD: readonly (readonly [string, Tab])[] = [['workflow-inbox', 'inbox'], ['workflow-work', 'work'], ['workflow-review', 'review'], ['workflow-tasks', 'tasks']]

/** What a failing state is told as when the session starts. */
const TOLD = /^The place of an earlier version could not be taken over: .*the state is broken/

/** What a session of before the one pane left in `$.state`: the seat, the pane a full view went back to, and a tab that only this version writes. */
function leftBehind(on: Parameters<typeof stateHolds>[0], { seat = 'reader', seatFrom, tab }: { seat?: string; seatFrom?: unknown; tab?: Tab }) {
  return { seat: stateHolds(on, 'seat', seat), seatFrom: stateHolds(on, 'seatFrom', seatFrom), tab: stateHolds(on, 'tab', tab) }
}

/** A session that starts over what an earlier version left; the values it left, as the state keeps them. */
async function startedOver($: TestEngine, on: TestOn, left: Parameters<typeof leftBehind>[1]) {
  const state = leftBehind(on, left)

  fakeHost(on, { commands: NO_FORGE })
  await startSession($)

  return state
}

for (const [pane, tab] of OLD) {
  test(`the ${pane} that a full view went back to is taken over as the ${tab} tab, once`, async ($, on) => {
    const state = await startedOver($, on, { seatFrom: pane })

    expect(state.tab.kept).toBe(tab)
    expect(state.seatFrom.kept).toBeNull()
  })
}

test('a pane that no tab stands for gives the Work tab', async ($, on) => {
  const state = await startedOver($, on, { seatFrom: 'workflow-reader' })

  expect(state.tab.kept).toBeUndefined()
  expect(state.seatFrom.kept).toBeNull()
})

for (const tab of TABS) {
  test(`the ${tab} tab the new version stored wins over the old pane`, async ($, on) => {
    const state = await startedOver($, on, { seatFrom: 'workflow-review', tab })

    expect(state.tab.kept).toBe(tab)
    expect(state.seatFrom.kept).toBeNull()
  })
}

test('the old pane is not taken over when the person was not in a full view', async ($, on) => {
  const state = await startedOver($, on, { seat: 'dock', seatFrom: 'workflow-review' })

  expect(state.tab.kept).toBeUndefined()
})

test('the old value does not come back over a tab chosen later', async ($, on) => {
  const state = await startedOver($, on, { seatFrom: 'workflow-review' })

  state.tab.kept = 'tasks'
  await startSession($)
  expect(state.tab.kept).toBe('tasks')
})

test('the panes of before the one pane are closed when the session starts, and the one pane stays open', async ($, on) => {
  const trace = fakeHost(on, { commands: NO_FORGE })

  for (const id of [WORK_PANE, 'workflow-inbox', 'workflow-review', 'workflow-tasks', 'workflow-reader', 'workflow-workbench']) trace.panes.open({ id, title: id })

  await startSession($)
  expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
  expect(trace.opens).toEqual([])
})

test('panes that cannot be listed when the session starts are told, and the session starts', async ($, on) => {
  const trace = fakeHost(on, { commands: NO_FORGE, brokenPanes: 'no panes here' })

  await startSession($)
  expect(trace.toasts).toContainEqual(expect.stringMatching(/^A pane of an earlier version could not be closed: .*no panes here/))
})

for (const [what, key] of [['read', 'seatFrom'], ['written', 'tab']] as const) {
  test(`a state that cannot be ${what} is told when the session starts, which goes on and closes the old panes`, async ($, on) => {
    const trace = fakeHost(on, { commands: NO_FORGE })

    stateHolds(on, 'seat', 'reader')
    if (what === 'written') stateHolds(on, 'seatFrom', 'workflow-review')
    on(what === 'read' ? 'state.get' : 'state.set', { plugin: 'workflow', key } as object, () => ({ deny: 'the state is broken' }))
    trace.panes.open({ id: 'workflow-inbox', title: 'Needs you' })
    trace.panes.open({ id: WORK_PANE, title: 'Work' })
    await startSession($)
    expect(trace.toasts).toContainEqual(expect.stringMatching(TOLD))
    expect(trace.registered).toEqual(['work'])
    expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
  })
}
