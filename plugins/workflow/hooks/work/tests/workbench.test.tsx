import { expect, test } from 'claude-code/testing'

import { cellsOf } from '../view/cells'
import { TWO_FROM, layoutOf } from '../view/workbench'
import { ask, hotkeys } from './inbox-kit'
import { texts } from './session-kit'
import { columnsOf, openWorkbench, WIDTHS, workbenchSession, wideTexts } from './workbench-kit'

test('three columns stand side by side from 130 columns, each under its own heading and as wide as the layout says', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($, { columns: 130 })
  const columns = await columnsOf(ui)

  expect(layoutOf(130)).toEqual({ kind: 'three', widths: [42, 42, 42] })
  expect(columns.map(({ key }) => key)).toEqual(['column-work', 'column-review', 'column-needs'])
  expect(columns.map(({ head }) => head)).toEqual(['WORK ITEMS', 'TASKS', 'NEEDS YOU · 3'])
  expect(columns.map(({ width }) => width)).toEqual([42, 42, 42])
  expect(columns[1]?.text).toContain('REVIEW')
  await ui.unmount()
})

for (const columns of [100, 129]) {
  test(`two columns stand side by side at ${columns} columns, the first holding Work, Tasks and Review`, async ($, on) => {
    await workbenchSession($, on)

    const ui = await openWorkbench($, { columns })
    const shown = await columnsOf(ui)

    expect(shown.map(({ key }) => key)).toEqual(['column-work', 'column-needs'])
    expect(shown.map(({ width }) => width)).toEqual(WIDTHS[columns])
    expect(shown[0]?.text).toMatch(/WORK ITEMS .*TASKS .*REVIEW/)
    expect(shown[1]?.head).toBe('NEEDS YOU · 3')
    await ui.unmount()
  })
}

for (const columns of [24, 80, 99]) {
  test(`a pane ${columns} columns wide says it needs more room and offers the dock, and draws no column`, async ($, on) => {
    await workbenchSession($, on)

    const ui = await openWorkbench($, { columns })
    const drawn = await texts(ui)

    expect(drawn).toEqual(['Workbench', `needs ${TWO_FROM} columns,`, `this pane has ${columns}.`])
    expect(await columnsOf(ui)).toEqual([])
    expect(await hotkeys(ui)).toEqual(['w: Dock w'])
    expect(drawn.filter(text => cellsOf(text) > columns)).toEqual([])
    await ui.unmount()
  })
}

for (const columns of [100, 129, 130, 200]) {
  test(`at ${columns} columns every element key differs and nothing that cannot wrap is wider than a column`, async ($, on) => {
    await workbenchSession($, on)

    const ui = await openWorkbench($, { columns })
    const keys = (await ui.findAll({})).flatMap(element => (element.key === undefined ? [] : [element.key]))

    expect(keys.length).toBeGreaterThan(30)
    expect(new Set(keys).size).toBe(keys.length)
    expect(await wideTexts(ui, columns)).toEqual([])
    await ui.unmount()
  })
}

test('no hotkey stands twice in the Workbench, and the keys of the open item and of the seat are all there', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($)
  const keys = (await hotkeys(ui)).map(hotkey => hotkey.split(':')[0])

  expect(new Set(keys).size).toBe(keys.length)
  expect(keys).toEqual(expect.arrayContaining(['j', 'k', 'v', 'f', 'w', '0', '1', '2']))
  await ui.unmount()
})

test('Needs you stands in its own column, so Work does not offer the way to it', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($)

  expect(await ui.find({ key: 'open-needs-you' })).toBeUndefined()
  await ui.unmount()
})

test('the hints are drawn only while the pane has the keyboard', async ($, on) => {
  await workbenchSession($, on)

  const idle = await openWorkbench($, { isFocused: false })
  const keys = (await hotkeys(idle)).map(hotkey => hotkey.split(':')[0])

  expect(keys.filter(key => /^[a-z]$/.test(key ?? ''))).toEqual([])
  await idle.unmount()
})

