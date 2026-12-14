import { expect, test } from 'claude-code/testing'

import { HEADING } from '../inbox/answers'
import { questionKey } from '../inbox/collect'
import { slug } from '../view/inbox'
import { FEWEST_ROWS } from '../view/field-rows'
import { fakeHost, ROOT, TREE } from './fixtures'
import { asked, askedTab, FULL, type InboxSize, type InboxUi, mountInbox, openInbox, openItem, shownText, titles, write } from './inbox-kit'
import { FILE, HOST, QUESTIONS } from './questions-kit'
import { runWork, startSession } from './session-kit'
import { openWorkbench, workbenchSession } from './workbench-kit'

const LONG = 'word '.repeat(60).trim()
const LINES = 'The first reason\n\n- Q9: not an answer\nThe last reason'
const Q1 = `q:${ROOT}:Q1`
const Q2 = `q:${ROOT}:Q2`

/** How many rows the answer field of the open item has. */
async function fieldRows(ui: InboxUi): Promise<unknown> {
  return (await ui.find({ type: 'Input' }))?.props.rows
}

/** Types a text in the answer field of the open item, without Enter. */
async function type(ui: InboxUi, text: string) {
  const { key = '' } = (await ui.find({ type: 'Input' })) ?? {}

  await ui.input({ key, text, kind: 'change' })
}

const PLACES: { where: string; size: InboxSize; rows: number }[] = [
  { where: 'a docked card', size: { columns: 60 }, rows: 10 },
  { where: 'a Reader without a list', size: { ...FULL, columns: 60 }, rows: 9 },
  { where: 'a Reader beside its list', size: { ...FULL, columns: 160 }, rows: 3 },
]

for (const { where, size, rows } of PLACES) {
  test(`the answer field of ${where} grows with a long text, and shrinks when it is taken out`, async ($, on) => {
    const { ui } = await askedTab($, on, [['Which port?']], size)

    expect(await fieldRows(ui)).toBe(FEWEST_ROWS)
    await type(ui, LONG)
    expect(await fieldRows(ui)).toBe(rows)
    await type(ui, '')
    expect(await fieldRows(ui)).toBe(FEWEST_ROWS)
    await ui.unmount()
  })
}

for (const [where, size] of [['docked', { columns: 60 }], ['in the Reader', { ...FULL, columns: 60 }]] as const) {
  test(`the answer field ${where} is never taller than a low window shows, and typing on redraws nothing then`, async ($, on) => {
    const { trace, ui } = await askedTab($, on, [['Which port?']], { ...size, scroll: { offset: 0, bodyRows: 15 } })

    await type(ui, LONG)
    expect(await fieldRows(ui)).toBe(5)

    const before = trace.repaints

    await type(ui, `${LONG} ${LONG}`)
    expect(await fieldRows(ui)).toBe(5)
    expect(trace.repaints).toBe(before)
    await ui.unmount()
  })
}

test('the answer field of the Workbench is never taller than a low window shows', async ($, on) => {
  await workbenchSession($, on)
  await runWork($, 'wide')

  const ui = await mountInbox($, { ...FULL, scroll: { offset: 0, bodyRows: 15 } })

  await type(ui, LONG)
  expect(await fieldRows(ui)).toBe(5)
  await ui.unmount()
})

test('the answer field of the Workbench grows with a long text', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($, { columns: 130 })

  await type(ui, LONG)
  expect(await fieldRows(ui)).toBe(20)
  await ui.unmount()
})

test('typing redraws the pane only when the field needs another row', async ($, on) => {
  const { trace, ui } = await askedTab($, on, [['Which port?']])
  const before = trace.repaints

  await type(ui, 'o')
  await type(ui, 'on')
  expect(trace.repaints).toBe(before)
  await type(ui, LONG)
  expect(trace.repaints).toBe(before + 1)
  await type(ui, `${LONG}s`)
  expect(trace.repaints).toBe(before + 1)
  await ui.unmount()
})

test('what is typed is counted again at the width of a pane that was resized', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which port?']], { columns: 60 })

  await type(ui, LONG)
  await ui.unmount()

  const wide = await openInbox($, { columns: 120 })

  expect(await fieldRows(wide)).toBe(4)
  await wide.unmount()
})

test('the field has its fewest rows again once the answer is kept', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which port?']])

  await type(ui, LONG)
  await write(ui, Q1, LONG)
  expect(await fieldRows(ui)).toBe(FEWEST_ROWS)
  expect(await shownText(ui)).toContain(`→ ${LONG}`)
  await ui.unmount()
})

test('the field has its fewest rows on another item, and on the first one when it is opened again', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which port?'], ['Which host?']])

  await openItem(ui, Q1)
  await type(ui, LONG)
  await openItem(ui, Q2)
  expect(await fieldRows(ui)).toBe(FEWEST_ROWS)
  await openItem(ui, Q1)
  expect(await fieldRows(ui)).toBe(FEWEST_ROWS)
  await ui.unmount()
})

test('picking an option leaves what is typed, and the height of its field, alone', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which flag?', { options: ['--tz', '--zone'] }]])

  await type(ui, LONG)
  expect(await fieldRows(ui)).toBe(10)
  await ui.press({ key: `choice-${slug(Q1)}-0` })
  expect(await fieldRows(ui)).toBe(10)
  await ui.unmount()
})

test('an answer of several lines is shown line by line, and sent whole under its own bullet', async ($, on) => {
  const { trace, ui } = await askedTab($, on, [['Which port?'], ['Which host?']])

  await write(ui, Q1, LINES)
  expect(await shownText(ui)).toContain('→ The first reason\n\n  - Q9: not an answer\n  The last reason')
  await write(ui, Q2, 'localhost')
  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([[HEADING, '', '- Q1 ("Which port?"): The first reason', '', '  - Q9: not an answer', '  The last reason', '- Q2 ("Which host?"): localhost'].join('\n')])
  await ui.unmount()
})

test('Decide for me sends an answer of several lines under its own bullet too', async ($, on) => {
  const trace = await asked($, on, [['Which port?'], ['Which host?']])
  const ui = await openInbox($)

  await write(ui, Q1, LINES)
  await ui.press({ key: 'yolo' })
  expect(trace.prompts[0]).toContain('The first reason\n\n  - Q9: not an answer\n  The last reason\n\nDecide these yourself')
  await ui.unmount()
})

test('an answer of several lines stays one line of questions.md, so that the questions after it are still read', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE.replace('- **Q5**', '- **Q9** (asked 2026-12-10): Another?\n- **Q5**') } })

  await startSession($)

  const ui = await openInbox($)

  await write(ui, questionKey({ worktree: TREE, id: 'Q4' }), LINES)
  await ui.press({ key: 'send' })
  expect(trace.files.get(QUESTIONS)).toContain('T3.\n  Answered: The first reason - Q9: not an answer The last reason (1970-01-01)\n- **Q9**')
  expect(await titles(ui)).toEqual(['Q9 Another?'])
  await ui.unmount()
})
