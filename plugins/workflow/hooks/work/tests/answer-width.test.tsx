import { expect, test } from 'claude-code/testing'

import { askedTab, FULL, type InboxSize, type InboxUi } from './inbox-kit'
import { openWorkbench, workbenchSession } from './workbench-kit'

/** The width of the box that holds the answer field of the open item. */
async function fieldWidth(ui: InboxUi): Promise<unknown> {
  const { key = '' } = (await ui.find({ type: 'Input' })) ?? {}

  return (await ui.find({ key: key.replace(/^answer-/, 'closing-') }))?.props.width
}

const PLACES: { where: string; size: InboxSize; width: number }[] = [
  { where: 'a narrow docked card', size: { columns: 30 }, width: 26 },
  { where: 'a wide docked card', size: { columns: 120 }, width: 116 },
  { where: 'a narrow Reader, which has no list', size: { ...FULL, columns: 60 }, width: 60 },
  { where: 'a wide Reader, beside its list', size: { ...FULL, columns: 160 }, width: 127 },
]

for (const { where, size, width } of PLACES) {
  test(`what is typed in the answer field of ${where} wraps at the room the item has`, async ($, on) => {
    const { ui } = await askedTab($, on, [['Which port?']], size)

    expect(await fieldWidth(ui)).toBe(width)
    await ui.unmount()
  })
}

test('what is typed in the answer field of the Workbench wraps inside the card of its column', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($, { columns: 130 })

  expect(await fieldWidth(ui)).toBe(38)
  await ui.unmount()
})
