import { expect, test } from 'claude-code/testing'

import { loadDrafts } from '../inbox/answers'
import { slug } from '../view/inbox'
import { fakeHost, ROOT, NO_FORGE, type TestEngine, type TestOn } from './fixtures'
import { startSession } from './session-kit'
import { ask, openInbox, pick, shownText, write } from './inbox-kit'

const OPTIONS = ['--tz', '--zone']
const Q1 = `q:${ROOT}:Q1`
const Q1_ID = slug(Q1)

/** A started session with `count` questions asked, each with the two options, and the Needs you tab open on them. */
async function askedInbox($: TestEngine, on: TestOn, count: number) {
  const trace = fakeHost(on, { commands: NO_FORGE })

  await startSession($)

  for (let at = 1; at <= count; at += 1) await ask($, `Name flag ${at}?`, { options: OPTIONS })

  return { trace, ui: await openInbox($) }
}

test('a choice then a note keeps both', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)

  await pick(ui, Q1, 0)
  await write(ui, Q1, 'shorter to type')
  expect(await shownText(ui)).toContain('→ --tz — shorter to type')
  await ui.unmount()
})

test('a note then a choice keeps both', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)

  await write(ui, Q1, 'shorter to type')
  await pick(ui, Q1, 1)
  expect(await shownText(ui)).toContain('→ --zone — shorter to type')
  await ui.unmount()
})

test('pressing the chosen option again clears only the choice', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)

  await pick(ui, Q1, 0)
  await write(ui, Q1, 'shorter to type')
  await pick(ui, Q1, 0)

  const shown = await shownText(ui)

  expect(shown).toContain('→ shorter to type')
  expect(shown).not.toContain('--tz —')
  await ui.unmount()
})

test('Undo clears the choice and the note', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)

  await pick(ui, Q1, 0)
  await write(ui, Q1, 'shorter to type')
  await ui.press({ key: `undo-${Q1_ID}` })
  expect(await shownText(ui)).not.toContain('→')
  await ui.unmount()
})

test('the sent message reads the choice, the note, or both joined by a dash', async ($, on) => {
  const { trace, ui } = await askedInbox($, on, 3)

  await pick(ui, Q1, 0)
  await write(ui, `q:${ROOT}:Q2`, 'neither fits')
  await pick(ui, `q:${ROOT}:Q3`, 1)
  await write(ui, `q:${ROOT}:Q3`, 'less typing')
  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([
    [
      'My answers from the Needs you tab:',
      '',
      '- Q1 ("Name flag 1?"): --tz',
      '- Q2 ("Name flag 2?"): neither fits',
      '- Q3 ("Name flag 3?"): --zone — less typing',
    ].join('\n'),
  ])
  await ui.unmount()
})

test('the answer field asks for a note once an option is chosen, and offers to replace it once there is one', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)
  const field = async () => (await ui.find({ key: `answer-${Q1_ID}` }))?.props.placeholder

  expect(await field()).toBe('Answer in your own words…')
  await pick(ui, Q1, 0)
  expect(await field()).toBe('Add a note…')
  await write(ui, Q1, 'shorter to type')
  expect(await field()).toBe('Replace the note…')
  await ui.unmount()
})

test('the chosen option is drawn as primary and the others are not', async ($, on) => {
  const { ui } = await askedInbox($, on, 1)
  const variants = async () => [(await ui.find({ key: `choice-${Q1_ID}-0` }))?.props.variant, (await ui.find({ key: `choice-${Q1_ID}-1` }))?.props.variant]

  expect(await variants()).toEqual([undefined, undefined])
  await pick(ui, Q1, 1)
  expect(await variants()).toEqual([undefined, 'primary'])
  await pick(ui, Q1, 1)
  expect(await variants()).toEqual([undefined, undefined])
  await ui.unmount()
})

test('a draft stored as one plain string loads as a note', () => {
  expect(loadDrafts([{ key: Q1, answer: ' --tz ' }, { key: 'q:Q2', choice: '--zone', note: 'x' }, { key: 'q:Q3', answer: '' }, 'junk'])).toEqual([
    { key: Q1, choice: null, note: '--tz' },
    { key: 'q:Q2', choice: '--zone', note: 'x' },
  ])
  expect(loadDrafts(undefined)).toEqual([])
})
