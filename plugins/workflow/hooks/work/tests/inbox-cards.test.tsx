import { expect, test } from 'claude-code/testing'

import { slug } from '../view/inbox'
import { CONSENT_DETAIL, CONSENT_KEY, CONTEXT, everyKind, GATE_ROW_KEY, HANDOFF_KEY, HELD_DRAFT, HELD_KEY, MANUAL_KEY, PLAN_QUESTION_KEY, QUESTION_KEY } from './inbox-cards-kit'
import { headings, type InboxUi, openItem, shownText, titles } from './inbox-kit'
import { PLAN } from './items-kit'

/** The Markdown of the open card, in order. */
async function markdown(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Markdown' })).map(drawn => String(drawn.props.text))
}

/** The buttons that have a hotkey, as `key: label`. */
async function hotkeys(ui: InboxUi): Promise<string[]> {
  return (await ui.findAll({ type: 'Button' })).filter(button => button.props.hotkey !== undefined).map(button => `${button.props.hotkey}: ${button.props.label}`)
}

test('one item of every kind stands in its section under its chip, and only the first is open', async ($, on) => {
  const { ui } = await everyKind($, on)
  const chips = (await ui.findAll({ type: 'Text', text: /^ [A-Z ]+ $/ })).map(text => text.text.trim())
  const borders = (await ui.findAll({ type: 'Box' })).filter(box => box.key?.startsWith('card-')).map(box => box.props.borderStyle)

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
    'Ready for your review: 2026-12-01-old',
    '#12 fix: typo fixed',
  ])
  expect(chips).toEqual(['PLAN APPROVAL', 'CONSENT', 'HELD', 'GATE', 'REVIEW', 'BLOCKED', 'READY', 'DONE'])
  expect(borders).toEqual(['bold', ...Array<string>(9).fill('round')])
  expect(await ui.findAll({ type: 'Input' })).toHaveLength(1)
  await ui.unmount()
})

test('a plan that waits for approval has a chip in a colour and with words no other kind has', async ($, on) => {
  const { ui } = await everyKind($, on)
  const chips = (await ui.findAll({ type: 'Text', text: /^ [A-Z ]+ $/ })).map(text => ({ word: text.text.trim(), color: text.props.color }))

  expect(chips.filter(chip => chip.color === 'planMode')).toEqual([{ word: 'PLAN APPROVAL', color: 'planMode' }])
  expect(await shownText(ui)).toContain('2 tasks · 19 lines · exact text kept')
  await ui.unmount()
})

const OPENED: { kind: string; key: string; keys: string[]; texts: string[] }[] = [
  { kind: 'a consent', key: CONSENT_KEY, keys: ['1: 1 Approve', '2: 2 Leave it as it is', '0: Send'], texts: [CONSENT_DETAIL] },
  { kind: 'a held reply', key: HELD_KEY, keys: ['1: 1 Approve', '2: 2 Skip', '0: Send'], texts: [HELD_DRAFT] },
  { kind: 'a gate row', key: GATE_ROW_KEY, keys: ['1: 1 Fix it', '2: 2 Defer', '3: 3 Reject', '0: Send'], texts: [] },
  { kind: 'a review line', key: MANUAL_KEY, keys: ['1: 1 Fix it', '2: 2 Ignore', '0: Send'], texts: [] },
  { kind: 'a question', key: QUESTION_KEY, keys: ['1: 1 --tz', '2: 2 --zone', '0: Send'], texts: [CONTEXT, 'shorter'] },
  { kind: 'a plan question', key: PLAN_QUESTION_KEY, keys: ['0: Send'], texts: ['The plan loads on `create`.'] },
]

for (const { kind, key, keys, texts } of OPENED) {
  test(`the open card of ${kind} alone has hotkeys, and draws its texts as they are stored`, async ($, on) => {
    const { ui } = await everyKind($, on)

    await openItem(ui, key)
    expect(await hotkeys(ui)).toEqual(keys)
    expect(await markdown(ui)).toEqual(texts)
    expect((await ui.findAll({ type: 'Input' })).map(input => input.key)).toEqual([`answer-${slug(key)}`])
    await ui.unmount()
  })
}

test('the plan card has Read and its own two keys, and hands the text over unmodified once it is read', async ($, on) => {
  const { ui, planKey } = await everyKind($, on)

  expect(await hotkeys(ui)).toEqual(['a: Approve a', 'c: Changes needed c', '0: Send'])
  expect(await markdown(ui)).toEqual([])

  await ui.press({ key: `more-${slug(planKey)}` })
  expect(await markdown(ui)).toEqual([PLAN])
  await ui.unmount()
})

test('a notice is opened to be read and put away, and takes no answer', async ($, on) => {
  const { ui } = await everyKind($, on)

  await openItem(ui, HANDOFF_KEY)
  expect(await markdown(ui)).toEqual(['#11 holds **T1**'])
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  await ui.press({ key: `seen-${slug(HANDOFF_KEY)}` })
  expect(await titles(ui)).not.toContain('Ready for your review: 2026-12-01-old')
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

test('a place in the worktree is a link to the file of that worktree', async ($, on) => {
  const { ui } = await everyKind($, on)

  await openItem(ui, GATE_ROW_KEY)
  expect((await ui.findAll({ type: 'Link' })).map(link => [link.props.label, link.props.href])).toEqual([['io.rs:41', 'file:///work/app/.claude/worktrees/feat%2B42-tz/src/io.rs']])
  await ui.unmount()
})
