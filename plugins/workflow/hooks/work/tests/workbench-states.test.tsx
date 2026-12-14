import { expect, test } from 'claude-code/testing'

import { READER_PANE, WORKBENCH_PANE } from '../panes'
import { fakeHost, NO_FORGE } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { settled } from './focus-kit'
import { hotkeys, moveRing, shownText } from './inbox-kit'
import { begin, DRAFT, FOLDER, PLAN, show } from './items-kit'
import { tamper } from './reader-kit'
import { keysOf, runWork, startSession } from './session-kit'
import { columnsOf, mountWorkbench, openWorkbench, viewId, workbenchSession } from './workbench-kit'

test('the ring moving to an element of another card of Needs you in the Workbench opens that card', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($)
  const before = await viewId(ui)
  const other = (await ui.findAll({ type: 'Button' })).map(({ key = '' }) => key).find(key => key.startsWith('open-q-') && key !== `open-${before}`)

  await moveRing($, other ?? '', WORKBENCH_PANE)
  await ui.unmount()

  const again = await mountWorkbench($)

  expect(before).not.toBe('')
  expect(`open-${await viewId(again)}`).toBe(other)
  await again.unmount()
})

test('the ring moving to an element of Work, Tasks or Review in the Workbench leaves the open card as it was', async ($, on) => {
  await workbenchSession($, on)

  const ui = await openWorkbench($)
  const before = await viewId(ui)
  const elements = (await ui.findAll({ type: 'Button' })).map(({ key = '' }) => key).filter(key => /^(run|review|fold|toggle)/.test(key))

  for (const element of elements) await moveRing($, element, WORKBENCH_PANE)

  await ui.unmount()

  const again = await mountWorkbench($)

  expect(elements.length).toBeGreaterThan(0)
  expect(await viewId(again)).toBe(before)
  await again.unmount()
})

test('the dock button of a pane too narrow for columns shows the docked tab it came from, with the keyboard, and closes the Workbench', async ($, on) => {
  const trace = await workbenchSession($, on)

  await runWork($, 'wide')
  trace.opens.length = 0

  const ui = await mountWorkbench($, { columns: 80 })

  await ui.press({ key: 'narrow-dock' })
  expect(trace.opens).toHaveLength(1)
  expect(trace.opens[0]).toMatchObject({ id: 'workflow-work', title: 'Work', focus: true })
  expect(trace.panes.has(WORKBENCH_PANE)).toBe(false)
  await ui.unmount()
})

test('the dock button of a Workbench with columns shows the docked tab it came from, with the keyboard, and closes the Workbench', async ($, on) => {
  const trace = await workbenchSession($, on)
  const ui = await openWorkbench($)

  trace.opens.length = 0
  await ui.press({ key: 'hint-dock' })
  expect(trace.opens).toEqual([{ id: 'workflow-work', title: 'Work', focus: true, placement: undefined, closeOnEscape: undefined }])
  expect(trace.panes.has(WORKBENCH_PANE)).toBe(false)
  await ui.unmount()
})

test('the reader hint opens the Reader in place of the Workbench, which keeps the docked tab the Workbench came from for Escape to go back to', async ($, on) => {
  const from = stateHolds(on, 'seatFrom', 'workflow-review')
  const trace = await workbenchSession($, on)
  const ui = await openWorkbench($)

  expect(from.kept).toBe('workflow-work')
  trace.opens.length = 0
  await ui.press({ key: 'hint-reader' })
  expect(trace.opens.map(({ id }) => id)).toEqual([READER_PANE])
  expect(trace.panes.has(WORKBENCH_PANE)).toBe(false)
  expect(from.kept).toBe('workflow-work')
  await ui.unmount()
})

test('a failing read of the source state is told under the Needs you heading while Work, Tasks and Review are drawn', async ($, on) => {
  let isBroken = false

  on('state.get', { plugin: 'workflow', key: 'source' } as object, (_, e, next) => (isBroken ? { deny: 'source is locked' } : next(e)))
  await workbenchSession($, on)
  isBroken = true

  const ui = await openWorkbench($)
  const [work, review, needs] = await columnsOf(ui)

  expect(needs?.text).toContain('NEEDS YOU · ?')
  expect(needs?.text).toContain('source is locked')
  expect(work?.text).toContain('WORK ITEMS')
  expect(review?.text).toContain('TASKS')
  expect(review?.text).toContain('REVIEW')
  await ui.unmount()
})

test('with no work item, plan, review or question each column keeps its heading, says it is empty and the pane draws', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)

  const ui = await openWorkbench($)
  const [work, review, needs] = await columnsOf(ui)

  expect(work?.text).toContain('WORK ITEMS')
  expect(work?.text).toContain('No work item yet.')
  expect(review?.text).toContain('TASKS')
  expect(review?.text).toContain('No worktree has a plan.')
  expect(review?.text).toContain('REVIEW')
  expect(review?.text).toContain('No worktree has a review yet.')
  expect(needs?.text).toContain('NEEDS YOU · 0')
  expect(needs?.text).toContain('Nothing needs you right now.')
  await ui.unmount()
})

test('questions that cannot be read are told under the Needs you heading while Work, Tasks and Review are drawn', async ($, on) => {
  let isBroken = false

  on('state.get', { plugin: 'workflow', key: 'questions' } as object, (_, e, next) => (isBroken ? { deny: 'questions are locked' } : next(e)))
  await workbenchSession($, on)
  isBroken = true

  const ui = await openWorkbench($)
  const [work, review, needs] = await columnsOf(ui)

  expect(needs?.text).toContain('NEEDS YOU · ?')
  expect(needs?.text).toContain('Needs you could not be read: ')
  expect(needs?.text).toContain('questions are locked')
  expect(work?.text).toContain('WORK ITEMS')
  expect(work?.text).toContain('feat/export-core')
  expect(review?.text).toContain('TASKS')
  expect(review?.text).toContain('REVIEW')
  expect(review?.text).toContain('GENERAL-18')
  await ui.unmount()
})

test('a plan whose stored text changed under its approval says so in red in the Workbench and is not called the exact one, as in the Reader', async ($, on) => {
  const trace = await begin($, on, { files: { [DRAFT]: PLAN } })

  await show($)
  await runWork($, 'wide')

  const first = await mountWorkbench($)

  expect(await shownText(first)).toContain('exact text kept')
  await first.unmount()
  tamper(trace, `${PLAN}more\n`)
  await runWork($, 'wide')

  const ui = await mountWorkbench($)
  const [line] = await ui.findAll({ type: 'Text', text: /an approval is for another text, sha/ })

  expect(line?.props.color).toBe('error')
  expect(await shownText(ui)).not.toContain('approved = stored')
  expect(await shownText(ui)).toContain('2 tasks · 20 lines')
  expect(await hotkeys(ui)).toContain('a: Approve a')
  await ui.unmount()
})

test('Answer in Needs you of a review line in the Workbench opens that card there and not the docked tab', async ($, on) => {
  const trace = await workbenchSession($, on)
  const ui = await openWorkbench($)
  const finding = await viewId(ui)
  const question = (await ui.findAll({ type: 'Button' })).map(({ key = '' }) => key).find(key => key.startsWith('open-q-'))

  await moveRing($, question ?? '', WORKBENCH_PANE)
  expect(await viewId(ui)).not.toBe(finding)
  trace.opens.length = 0
  await ui.press({ key: `review:${FOLDER}:GENERAL-18:src/tz.rs:` })
  await ui.press({ key: `answer-review:${FOLDER}:GENERAL-18:src/tz.rs:` })
  await settled()
  expect(trace.opens).toEqual([])
  await ui.unmount()

  const again = await mountWorkbench($)

  expect(await viewId(again)).toBe(finding)
  await again.unmount()
})

test('a finding open in both Review and Needs you draws its stored text in both without a key standing twice', async ($, on) => {
  const text = 'decide on a test\n\n- first reason\n- second reason'

  await workbenchSession($, on, text)

  const ui = await openWorkbench($)

  await ui.press({ key: `review:${FOLDER}:GENERAL-18:src/tz.rs:` })

  const keys = await keysOf(ui)
  const shown = await shownText(ui)

  expect(shown.split('second reason')).toHaveLength(3)
  expect(new Set(keys).size).toBe(keys.length)
  await ui.unmount()
})
