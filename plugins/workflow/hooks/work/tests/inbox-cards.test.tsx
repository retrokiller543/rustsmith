import { expect, test } from 'claude-code/testing'

import { slug } from '../view/inbox'
import { CONSENT_DETAIL, CONSENT_KEY, CONTEXT, everyKind, GATE_ROW_KEY, HANDOFF_KEY, HELD, HELD_DRAFT, heldKey, MANUAL_KEY, PLAN_QUESTION_KEY, QUESTION_KEY } from './inbox-cards-kit'
import { cards, fields, headings, hotkeys, markdown, openReader, openItem, shownText, titles, type InboxUi } from './inbox-kit'
import { PLAN } from './items-kit'
import { links } from './session-kit'

/** The word and the colour of each chip, in order. */
async function chips(ui: InboxUi) {
  return (await ui.findAll({ type: 'Text', text: /^ [A-Z ]+ $/ })).map(text => ({ word: text.text.trim(), color: text.props.color }))
}

test('one item of every kind stands in its section under its chip, and only the first is open', async ($, on) => {
  const { ui } = await everyKind($, on)

  expect(await headings(ui)).toEqual(['DECISIONS · 5', 'QUESTIONS · 2', 'NOTIFICATIONS · 3'])
  expect(await titles(ui)).toEqual([
    'Approve this plan: CSV export',
    'Give up old',
    '#12 reply: rename it',
    'F1 handle leaks',
    'GENERAL-18 src/tz.rs:7 decide whether the retry path needs a test',
    'Q1 Name the flag?',
    'Load on create?',
    'Gate blocked on main',
    'Ready for your review: 2026-12-12-export',
    '#12 fix: typo fixed',
  ])
  expect((await chips(ui)).map(chip => chip.word)).toEqual(['PLAN APPROVAL', 'CONSENT', 'HELD', 'GATE', 'REVIEW', 'BLOCKED', 'READY', 'DONE'])
  expect((await cards(ui)).map(card => card.border)).toEqual(['bold', ...Array<string>(9).fill('round')])
  expect(await fields(ui)).toHaveLength(1)
  await ui.unmount()
})

test('a plan that waits for approval has a chip in a colour and with words no other kind has', async ($, on) => {
  const { ui } = await everyKind($, on)

  expect((await chips(ui)).filter(chip => chip.color === 'planMode')).toEqual([{ word: 'PLAN APPROVAL', color: 'planMode' }])
  expect(await shownText(ui)).toContain('2 tasks · 19 lines · exact text kept')
  await ui.unmount()
})

const OPENED: { kind: string; key: string | Promise<string>; keys: string[]; texts: string[] }[] = [
  { kind: 'a consent', key: CONSENT_KEY, keys: ['1: 1 Approve', '2: 2 Leave it as it is', '0: Send'], texts: [CONSENT_DETAIL] },
  { kind: 'a held reply', key: heldKey(HELD), keys: ['1: 1 Approve', '2: 2 Skip', '0: Send'], texts: [HELD_DRAFT] },
  { kind: 'a gate row', key: GATE_ROW_KEY, keys: ['1: 1 Fix it', '2: 2 Defer', '3: 3 Reject', '0: Send'], texts: [] },
  { kind: 'a review line', key: MANUAL_KEY, keys: ['1: 1 Fix it', '2: 2 Ignore', '0: Send'], texts: [] },
  { kind: 'a question', key: QUESTION_KEY, keys: ['1: 1 --tz', '2: 2 --zone', '0: Send'], texts: [CONTEXT, 'shorter'] },
  { kind: 'a plan question', key: PLAN_QUESTION_KEY, keys: ['0: Send'], texts: ['The plan loads on `create`.'] },
]

for (const { kind, key: held, keys, texts } of OPENED) {
  test(`the open card of ${kind} alone has hotkeys, and draws its texts as they are stored`, async ($, on) => {
    const { ui } = await everyKind($, on)
    const key = await held

    await openItem(ui, key)
    expect(await hotkeys(ui)).toEqual(keys)
    expect(await markdown(ui)).toEqual(texts)
    expect(await fields(ui)).toEqual([`answer-${slug(key)}`])
    await ui.unmount()
  })
}

test('the plan card has Read and its own two keys, and hands the text over unmodified once it is read', async ($, on) => {
  const { ui, planKey } = await everyKind($, on)

  expect(await hotkeys(ui)).toEqual(['a: Approve a', 'c: Changes needed c', '0: Send'])
  expect(await markdown(ui)).toEqual([])

  await ui.press({ key: `more-${slug(planKey)}` })
  await ui.unmount()

  const reader = await openReader($)

  expect((await markdown(reader)).join('')).toBe(PLAN)
  await reader.unmount()
})

test('a notice is opened to be read and put away, and takes no answer', async ($, on) => {
  const { ui } = await everyKind($, on)

  await openItem(ui, HANDOFF_KEY)
  expect(await markdown(ui)).toEqual(['#11 holds **T1**'])
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  await ui.press({ key: `seen-${slug(HANDOFF_KEY)}` })
  expect(await titles(ui)).not.toContain('Ready for your review: 2026-12-12-export')
  await ui.unmount()
})

test('an answered item that is not open is a tick, its title and its answer', async ($, on) => {
  const { ui } = await everyKind($, on)

  await openItem(ui, QUESTION_KEY)
  await ui.press({ key: `choice-${slug(QUESTION_KEY)}-1` })
  await openItem(ui, GATE_ROW_KEY)

  const folded = await ui.find({ key: `open-${slug(QUESTION_KEY)}` })

  expect(folded?.text).toBe('✓ Q1 Name the flag? --zone')
  expect(await shownText(ui)).toContain('1/7')
  await ui.unmount()
})

test('a consent and a held reply that are not open say that their text is the exact one, which an approval is for as it is', async ($, on) => {
  const { ui } = await everyKind($, on)

  expect((await ui.findAll({ type: 'Text', text: /^(needs your approval|held reply) · exact text kept$/ })).map(({ text }) => text)).toEqual(['needs your approval · exact text kept', 'held reply · exact text kept'])
  await ui.unmount()
})

test('a question that is not open lists its options on its dim line', async ($, on) => {
  const { ui } = await everyKind($, on)

  expect((await ui.find({ type: 'Text', text: /--tz \/ --zone$/ }))?.text).toContain('--tz / --zone')
  await openItem(ui, QUESTION_KEY)
  expect(await ui.find({ type: 'Text', text: /--tz \/ --zone$/ })).toBeUndefined()
  await ui.unmount()
})

test('a place in the worktree is a link to the file of that worktree', async ($, on) => {
  const { ui } = await everyKind($, on)

  await openItem(ui, GATE_ROW_KEY)
  expect(await links(ui)).toEqual([['io.rs:41', 'file:///work/app/.claude/worktrees/feat%2B42-tz/src/io.rs']])
  await ui.unmount()
})
