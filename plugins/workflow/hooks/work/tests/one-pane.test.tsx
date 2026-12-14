import { expect, test } from 'claude-code/testing'

import { type Tab, TABS, WORK_PANE } from '../panes'
import { ROOT, type TestEngine } from './fixtures'
import { asked, hotkeys, type InboxSize, mountInbox, openCard, openItem, shownText } from './inbox-kit'
import { runWork, tabLabels, viewButtons } from './session-kit'
import { columnsOf, workbenchSession } from './workbench-kit'

/** The sizes the engine draws the pane at: docked beside the transcript, and over the whole window. */
const DOCK: InboxSize = { columns: 60, isFocused: true }
const WINDOW: InboxSize = { columns: 130, isFocused: true, placement: 'full' }

/** The view that is drawn: the Workbench by its columns, the Reader by its list, or a tab by the bold one of the tab bar. */
async function drawnView($: TestEngine, size: InboxSize): Promise<string> {
  const ui = await mountInbox($, size)
  const isWorkbench = (await columnsOf(ui)).length > 0
  const isReader = (await ui.find({ key: 'list' })) !== undefined
  const bold = (await ui.findAll({ type: 'Text' })).slice(0, (await tabLabels(ui)).length).find(text => text.props.bold === true)

  await ui.unmount()

  return isWorkbench ? 'workbench' : isReader ? 'reader' : (bold?.text ?? '')
}

/** Presses a button of the pane as it is drawn at a size. */
async function press($: TestEngine, size: InboxSize, key: string) {
  const ui = await mountInbox($, size)

  await ui.press({ key })
  await ui.unmount()
}

/** What the tab bar calls each tab of `workbenchSession`, whose counts are those of its questions and findings. */
const NAMES: Readonly<Record<Tab, RegExp>> = { work: /^Work$/, inbox: /^Needs you \d$/, tasks: /^Tasks$/, review: /^Review \d$/ }

for (const tab of TABS) {
  for (const key of ['f', 'w'] as const) {
    const view = key === 'f' && tab === 'inbox' ? 'reader' : 'workbench'

    test(`${key} on the ${tab} tab opens the ${view} in the whole window, and ${key} in it goes back to the tab`, async ($, on) => {
      const trace = await workbenchSession($, on)

      await runWork($, tab)
      await press($, DOCK, `hint-${key}`)
      expect(trace.panes.seated).toEqual({ id: WORK_PANE, isFull: true })
      expect(await drawnView($, WINDOW)).toBe(view)
      await press($, WINDOW, `hint-${key}`)
      expect(trace.panes.seated).toEqual({ id: WORK_PANE, isFull: false })
      expect(await drawnView($, DOCK)).toMatch(NAMES[tab])
    })
  }

  test(`the ${tab} tab draws no key twice, and its tabs are pressed by o, i, t and r only while it has the keyboard`, async ($, on) => {
    await workbenchSession($, on)
    await runWork($, tab)

    const ui = await mountInbox($, DOCK)
    const keys = (await ui.findAll({ type: 'Button' })).flatMap(({ props }) => (props.hotkey === undefined ? [] : [String(props.hotkey)]))

    expect(keys.slice(0, 4)).toEqual(['o', 'i', 't', 'r'])
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toEqual(expect.arrayContaining(['f', 'w']))
    await ui.unmount()

    const idle = await mountInbox($, { ...DOCK, isFocused: false })

    expect(await tabLabels(idle)).toHaveLength(4)
    expect(await hotkeys(idle)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^[a-z]: (dock|read|full view|workbench)$/)]))
    expect((await idle.find({ key: 'tab-work' }))?.props.hotkey).toBeUndefined()
    await idle.unmount()
  })

  test(`a press on ${tab} in the tab bar shows it in the one pane, with the keyboard`, async ($, on) => {
    const trace = await workbenchSession($, on)

    await runWork($, tab === 'work' ? 'review' : 'work')
    await press($, DOCK, `tab-${tab}`)
    expect(await drawnView($, DOCK)).toMatch(NAMES[tab])
    expect([...trace.panes.titles.keys()]).toEqual([WORK_PANE])
    expect(trace.panes.seated).toEqual({ id: WORK_PANE, isFull: false })
  })
}

test('the item that is open stays open through the Reader, the Workbench and back', async ($, on) => {
  await asked($, on, [['Which flag?'], ['Which port?']])
  await runWork($, 'inbox')

  const docked = await mountInbox($, DOCK)

  await openItem(docked, `q:${ROOT}:Q2`)

  const opened = await openCard(docked)

  await docked.press({ key: 'hint-f' })
  await docked.unmount()
  await press($, WINDOW, 'hint-w')
  expect(await drawnView($, WINDOW)).toBe('workbench')
  await press($, WINDOW, 'hint-f')
  expect(await drawnView($, WINDOW)).toBe('reader')
  await press($, WINDOW, 'hint-f')

  const again = await mountInbox($, DOCK)

  expect(await openCard(again)).toBe(opened)
  expect(opened).toContain('Q2')
  await again.unmount()
})

for (const [placement, view] of [['full', 'workbench'], ['inline', 'workbench'], ['dock', 'Work']] as const) {
  test(`with the Workbench as the seat, a pane the engine put at ${placement} draws ${view}`, async ($, on) => {
    await workbenchSession($, on)
    await runWork($, 'wide')
    expect(await drawnView($, { ...WINDOW, placement })).toBe(view)
  })
}

test('with nothing that needs the person f and w open the empty views, and go back', async ($, on) => {
  await asked($, on, [])
  await runWork($, 'inbox')
  await press($, DOCK, 'hint-f')

  const reader = await mountInbox($, WINDOW)

  expect(await tabLabels(reader)).toEqual([])
  expect(await shownText(reader)).toContain('Nothing needs you right now.')
  expect(await hotkeys(reader)).toEqual(['f: dock', 'w: workbench'])
  await reader.press({ key: 'hint-w' })
  await reader.unmount()
  expect(await drawnView($, WINDOW)).toBe('workbench')
  await press($, WINDOW, 'hint-w')
  expect(await drawnView($, DOCK)).toBe('Needs you')
})

test('Needs you that cannot be read says why under the tab bar, so that the other tabs stay in reach', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'questions are locked' }))
  await asked($, on, [])
  await runWork($, 'inbox')

  const ui = await mountInbox($, DOCK)

  expect(await tabLabels(ui)).toEqual(['Work', 'Needs you ?', 'Tasks', 'Review'])
  expect(await shownText(ui)).toContain('Needs you could not be drawn: ')
  expect(await shownText(ui)).toContain('questions are locked')
  expect((await viewButtons(ui)).map(({ key }) => key)).toEqual(['hint-f', 'hint-w'])
  await ui.press({ key: 'tab-tasks' })
  await ui.unmount()
  expect(await drawnView($, DOCK)).toBe('Tasks')
})

/** The pane where the engine puts it above the prompt of a terminal under 110 columns, as wide as the pane of a classic layout. */
const INLINE: InboxSize = { columns: 130, isFocused: true, placement: 'inline' }

/** The tabs of the tab bar that the pane draws at a size; none in a full view. */
async function barAt($: TestEngine, size: InboxSize): Promise<string[]> {
  const ui = await mountInbox($, size)
  const labels = await tabLabels(ui)

  await ui.unmount()

  return labels
}

/** Opens a full view from the Needs you tab, as its key does. */
async function openFull($: TestEngine, key: 'f' | 'w') {
  await runWork($, 'inbox')
  await press($, DOCK, `hint-${key}`)
}

for (const [key, view] of [['f', 'reader'], ['w', 'workbench']] as const) {
  test(`the ${view} that the engine ended in the fullscreen layout is drawn as its tab, with the tab bar, where the pane returns inline`, async ($, on) => {
    await workbenchSession($, on)
    await openFull($, key)
    expect(await barAt($, INLINE)).toEqual([])
    expect(await barAt($, WINDOW)).toEqual([])
    expect(await barAt($, INLINE)).toHaveLength(4)
    expect(await barAt($, { ...INLINE, columns: 90 })).toHaveLength(4)
  })

  test(`the ${view} that was only ever drawn inline stays, since the classic layout has no full seat`, async ($, on) => {
    await workbenchSession($, on)
    await openFull($, key)
    expect(await barAt($, INLINE)).toEqual([])
    expect(await barAt($, INLINE)).toEqual([])
  })

  test(`the ${view} opens again after the engine ended it`, async ($, on) => {
    await workbenchSession($, on)
    await openFull($, key)
    await barAt($, WINDOW)
    expect(await barAt($, INLINE)).toHaveLength(4)
    await press($, INLINE, 'tab-inbox')
    await press($, DOCK, `hint-${key}`)
    expect(await barAt($, INLINE)).toEqual([])
    expect(await barAt($, WINDOW)).toEqual([])
  })
}
