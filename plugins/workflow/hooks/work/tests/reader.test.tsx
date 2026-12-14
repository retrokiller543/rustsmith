import { expect, test } from 'claude-code/testing'

import { partsOf } from '../view/plan-text'
import { slug } from '../view/inbox'
import { ROOT } from './fixtures'
import { everyKind, QUESTION_KEY, stateHolds } from './inbox-cards-kit'
import { ask, askedFlags, askedTab, cards, fields, FULL, hotkeys, listed, markdown, mountInbox, openCard, openItem, requestHost, shownPart, shownText, THREE_PARTS, type InboxUi } from './inbox-kit'
import { PLAN, readyKey } from './items-kit'
import { afterTamper, openRows, planReader, rows, sourceShown } from './reader-kit'
import { sha256, tabLabels } from './session-kit'

const LONG = `${PLAN}\n## Notes\n\n${'A line of a paragraph that goes on for a while.\n\n'.repeat(900)}## End\n\nThe \u202eend.\n`
/** The docked tab, where `planReader` draws the Reader. */
const DOCKED = { placement: 'dock', isReader: false } as const
const PAGER = /^\d+ of \d+$/

/** The labels of the outline, in order. */
async function outline(ui: InboxUi): Promise<unknown[]> {
  return (await ui.findAll({ type: 'Button' })).filter(({ key }) => key?.startsWith('jump-')).map(({ props }) => props.label)
}

for (const columns of [100, 130]) {
  test(`at ${columns} columns the list stands beside the open item, with its place in it`, async ($, on) => {
    const { ui: reader } = await askedFlags($, on, 3, { ...FULL, columns })

    expect(await rows(reader)).toEqual(['▸ ? Q1 Name flag 1?', '  ? Q2 Name flag 2?', '  ? Q3 Name flag 3?'])
    expect(await shownText(reader)).toContain('QUESTIONS · 3')
    expect((await reader.find({ type: 'Text', text: PAGER }))?.text).toBe('1 of 3')
    expect(await reader.find({ key: 'pager' })).toBeUndefined()
    expect((await reader.find({ key: 'item' }))?.props.width).toBe(columns - 33)
    expect(await cards(reader)).toEqual([])
    await reader.unmount()
  })
}

for (const columns of [48, 99]) {
  test(`at ${columns} columns a line says which item is open in place of the list, and goes to the ones beside it`, async ($, on) => {
    const { ui: reader } = await askedFlags($, on, 3, { ...FULL, columns })
    const pager = async () => (await reader.find({ key: 'pager' }))?.text

    expect(await reader.find({ key: 'list' })).toBeUndefined()
    expect((await listed(reader)).map(({ title }) => title)).toEqual(['Q1 Name flag 1?'])
    expect(await pager()).toContain('1 of 3')
    expect(await reader.find({ key: 'pager-previous' })).toBeUndefined()
    await reader.press({ key: 'pager-next' })
    await reader.press({ key: 'pager-next' })
    expect(await pager()).toContain('3 of 3')
    expect((await listed(reader)).map(({ title }) => title)).toEqual(['Q3 Name flag 3?'])
    expect(await reader.find({ key: 'pager-next' })).toBeUndefined()
    await reader.press({ key: 'pager-previous' })
    expect(await pager()).toContain('2 of 3')
    await reader.unmount()
  })
}

test('the list keeps its place while the item scrolls, and is never higher than the window, with the open item in it', async ($, on) => {
  stateHolds(on, 'focus', `q:${ROOT}:Q15`)

  const { ui: reader } = await askedFlags($, on, 30, { ...FULL, scroll: { offset: 12, bodyRows: 20 } })

  expect((await reader.find({ key: 'list' }))?.props.marginTop).toBe(12)
  expect(await rows(reader)).toHaveLength(14)
  expect(await openRows(reader)).toEqual(['▸ ? Q15 Name flag 15?'])
  await reader.unmount()
})

test('every kind of item is one row of the list, cut to its width, and an answered one is ticked', async ($, on) => {
  const { ui: reader, planKey } = await everyKind($, on, FULL)

  await reader.press({ key: `open-${slug(QUESTION_KEY)}` })
  await reader.press({ key: `choice-${slug(QUESTION_KEY)}-0` })
  await reader.press({ key: `open-${slug(planKey)}` })

  const drawn = await rows(reader)

  expect(drawn).toHaveLength(10)
  expect(drawn.filter(row => row.length > 30 || row.includes('\n'))).toEqual([])
  expect(drawn.filter(row => row.startsWith('▸'))).toEqual(['▸ ▣ Approve this plan: CSV ex…'])
  expect(drawn).toContain('  ✓ Q1 Name the flag?')
  await reader.unmount()
})

test('a plan is shown unfolded with its answers, its outline and what is known of its stored text', async ($, on) => {
  const { ui, id } = await planReader($, on, PLAN)
  const digest = (await sha256(PLAN)).slice(0, 7)

  expect((await markdown(ui)).join('')).toBe(PLAN)
  expect(await shownText(ui)).toContain(`stored text · sha ${digest} · 19 lines · approved = stored`)
  expect(await outline(ui)).toEqual(['Acceptance criteria', 'Stacks', 'Tasks'])
  expect(await ui.find({ key: `more-${id}` })).toBeUndefined()
  expect(await fields(ui)).toEqual([`answer-${id}`])
  expect(await hotkeys(ui)).toEqual(['a: Approve a', 'c: Changes needed c', '0: Send', 'j: next', 'k: previous', 'n: note', 'v: source', 'f: dock', 'w: workbench'])
  await ui.unmount()
})

test('a stored text that changed under the digest of the plan is not called the approved one', async ($, on) => {
  const session = await planReader($, on, PLAN)

  expect(await shownText(session.ui)).toContain('exact text kept')

  const reader = await afterTamper($, session, `${PLAN}more\n`, FULL)

  expect((await markdown(reader)).join('')).toBe(`${PLAN}more\n`)
  expect(await shownText(reader)).toContain(`an approval is for another text, sha ${(await sha256(PLAN)).slice(0, 7)}`)
  expect(await shownText(reader)).toContain('This is not the text you would approve')
  expect(await shownText(reader)).not.toContain('approved = stored')
  expect((await reader.find({ key: 'item' }))?.text).not.toContain('exact text kept')
  await reader.unmount()
})

for (const [name, size] of [['the docked tab', {}], ['a Reader that a dialog docked', { isReader: true }], ['an inline Reader', { isReader: true, placement: 'inline' }]] as const) {
  test(`the card of ${name} does not call a stored text that changed the one to approve either`, async ($, on) => {
    const planKey = await readyKey(PLAN)

    stateHolds(on, 'expanded', [planKey])

    const session = await planReader($, on, PLAN, { ...DOCKED, ...size })

    expect(await shownText(session.ui)).toContain('This is the exact text you approve')
    expect(await shownText(session.ui)).toContain('exact text kept')

    const card = await afterTamper($, session, `${PLAN}more\n`, size)

    expect(await markdown(card)).toEqual([`${PLAN}more\n`])
    expect(await shownText(card)).toContain('This is not the text you would approve')
    expect(await shownText(card)).not.toContain('exact text')
    await card.unmount()
  })
}

test('an open card whose text is folded offers the approval, and does not call a stored text that changed the exact one', async ($, on) => {
  const session = await planReader($, on, PLAN, DOCKED)

  expect(await shownText(session.ui)).toContain('2 tasks · 19 lines · exact text kept')

  const card = await afterTamper($, session, `${PLAN}more\n`)

  expect(await openCard(card)).toBe(session.id)
  expect(await markdown(card)).toEqual([])
  expect(await hotkeys(card)).toContain('a: Approve a')
  expect(await shownText(card)).toContain('2 tasks · 20 lines')
  expect(await shownText(card)).not.toContain('exact text')
  await card.unmount()
})

test('a plan that is not open says nothing of its stored text, which is not checked there', async ($, on) => {
  const session = await planReader($, on, PLAN, DOCKED)

  await ask($, 'Which port?')

  const tab = await afterTamper($, session, `${PLAN}more\n`)

  await openItem(tab, `q:${ROOT}:Q1`)
  expect(await openCard(tab)).toBe(slug(`q:${ROOT}:Q1`))
  expect(await shownText(tab)).toContain('2 tasks · 20 lines')
  expect(await shownText(tab)).not.toContain('exact text')
  await tab.unmount()
})

test('v shows the open item as it is stored and back, with the invisible characters named only there', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [['Which zone?', { context: 'It **names**\u202e it.' }]], FULL)

  expect(await markdown(reader)).toEqual(['It **names**\u202e it.'])
  await reader.press({ key: 'hint-source' })
  expect(await markdown(reader)).toEqual([])
  expect(await sourceShown(reader)).toBe('It **names**⟨U+202E⟩ it.')
  await reader.press({ key: 'hint-source' })
  expect(await markdown(reader)).toHaveLength(1)
  await reader.unmount()
})

test('the two buttons switch the view of the open item, and the one that is shown changes nothing', async ($, on) => {
  const { ui, id } = await planReader($, on, PLAN)

  await ui.press({ key: `rendered-${id}` })
  expect((await markdown(ui)).join('')).toBe(PLAN)
  await ui.press({ key: `source-${id}` })
  expect(await sourceShown(ui)).toBe(PLAN)
  await ui.press({ key: `source-${id}` })
  expect(await sourceShown(ui)).toBe(PLAN)
  await ui.press({ key: `rendered-${id}` })
  expect((await markdown(ui)).join('')).toBe(PLAN)
  await ui.unmount()
})

test('an item without a text says so as Source', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [['Which port?']], FULL)

  expect(await shownText(reader)).not.toContain('There is no text')
  await reader.press({ key: 'hint-source' })
  expect(await shownText(reader)).toContain('There is no text besides the title.')
  await reader.unmount()
})

test('the parts of a plan joined are its stored text, as Source and as Markdown', async ($, on) => {
  const { ui, id } = await planReader($, on, LONG)
  const count = partsOf(LONG).length
  const read = async (shown: () => Promise<string>) => {
    const parts = [await shown()]

    for (let at = 1; at < count; at++) {
      await ui.press({ key: `next-${id}` })
      parts.push(await shown())
    }

    return parts.join('')
  }

  expect(count).toBeGreaterThan(2)
  expect(await read(async () => (await markdown(ui)).join(''))).toBe(LONG)

  for (let at = 1; at < count; at++) await ui.press({ key: `back-${id}` })

  await ui.press({ key: 'hint-source' })
  expect((await read(() => sourceShown(ui))).replace('⟨U+202E⟩', '\u202e')).toBe(LONG)
  await ui.unmount()
})

test('a heading of the outline turns to the part it is in', async ($, on) => {
  const { ui, id } = await planReader($, on, LONG)

  expect(await outline(ui)).toEqual(['Acceptance criteria', 'Stacks', 'Tasks', 'Notes', 'End'])
  expect(await shownText(ui)).toContain(`part 1 of ${partsOf(LONG).length}:`)
  await ui.press({ key: `jump-${id}-4` })
  expect((await markdown(ui)).at(-1)).toBe('## End\n\nThe \u202eend.\n')
  expect(await ui.find({ key: `at-${id}-4` })).toBeDefined()
  await ui.unmount()
})

test('an outline lists forty headings and says how many more there are', async ($, on) => {
  const { ui } = await planReader($, on, `${PLAN}${Array.from({ length: 40 }, (_, at) => `\n## Note ${at}\n`).join('')}`)

  expect(await outline(ui)).toHaveLength(40)
  expect(await shownText(ui)).toContain('and 3 more')
  await ui.unmount()
})

test('a question has no outline and no line about a stored text', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [['Which zone?', { context: '## A heading\n\ntext' }]], FULL)

  expect(await outline(reader)).toEqual([])
  expect(await shownText(reader)).not.toContain('stored text')
  await reader.unmount()
})

test('an answer given in the Reader is the draft of the tab, and is sent from there', async ($, on) => {
  const { trace, ui: reader } = await askedFlags($, on, 2, FULL)
  const [first] = await listed(reader)

  await reader.press({ key: `choice-${first?.id}-1` })
  await reader.input({ key: `answer-${first?.id}`, text: 'shorter' })
  expect(await shownText(reader)).toContain('1/2')

  expect(await reader.find({ key: `undo-${first?.id}` })).toBeDefined()
  await reader.press({ key: 'hint-f' })
  await reader.press({ key: 'send' })
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('--zone')
  expect(trace.prompts[0]).toContain('shorter')
  expect((await listed(reader)).map(({ title }) => title)).toEqual(['Q2 Name flag 2?'])
  await reader.unmount()
})

test('a Reader the engine drew inline draws the cards of the tab with the text of the plan, and the keys of the Reader', async ($, on) => {
  const { ui, id } = await planReader($, on, PLAN, { placement: 'inline', columns: 60 })

  expect((await cards(ui)).map(card => card.id)).toEqual([id])
  expect(await markdown(ui)).toEqual([PLAN])
  expect(await ui.find({ key: `more-${id}` })).toBeUndefined()
  expect(await ui.find({ key: 'list' })).toBeUndefined()
  expect(await tabLabels(ui)).toEqual([])
  expect((await hotkeys(ui)).filter(key => /^[fvw]/.test(key))).toEqual(['f: dock', 'w: workbench'])
  expect(await shownText(ui)).toContain('esc: leave')
  await ui.unmount()
})

test('a Reader that a dialog docked draws the docked tab, and f gives it the whole window back', async ($, on) => {
  const { trace, ui, id } = await planReader($, on, PLAN, { placement: 'dock', columns: 60 })

  expect(await tabLabels(ui)).toEqual(['Work', 'Needs you 1', 'Tasks', 'Review'])
  expect(await ui.find({ key: `more-${id}` })).toBeDefined()
  trace.opens.length = 0
  await ui.press({ key: 'hint-f' })
  expect(trace.opens).toMatchObject([{ id: 'workflow-work', placement: 'full' }])
  await ui.unmount()
})

test('a long text of a question is read part by part', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [['Which zone?', { context: THREE_PARTS }]], FULL)
  const [one] = await listed(reader)

  await reader.press({ key: `next-${one?.id}` })
  expect(await shownPart(reader)).toBe('part 2 of 3')
  await reader.unmount()
})

test('a notice is put away in the Reader, which says so when nothing is left', async ($, on) => {
  const { ui: reader } = await askedTab($, on, [], { ...FULL, host: requestHost([{ number: 12, kind: 'fix', summary: 'typo fixed', at: 'then' }]) })
  const [one] = await listed(reader)

  expect(await shownText(reader)).not.toContain('0: send')
  await reader.press({ key: `seen-${one?.id}` })
  expect(await shownText(reader)).toContain('Nothing needs you right now.')
  await reader.unmount()
})

test('a full Reader with nothing left to read still says f and Escape leave and w opens the Workbench, and w opens it', async ($, on) => {
  const { trace, ui: reader } = await askedTab($, on, [], { ...FULL, host: requestHost([{ number: 12, kind: 'fix', summary: 'typo fixed', at: 'then' }]) })
  const [one] = await listed(reader)

  await reader.press({ key: `seen-${one?.id}` })
  expect(await hotkeys(reader)).toEqual(['f: dock', 'w: workbench'])
  expect(await shownText(reader)).toContain('esc: leave')
  trace.opens.length = 0
  await reader.press({ key: 'hint-w' })
  expect(trace.opens).toMatchObject([{ id: 'workflow-work', title: 'Workbench', placement: 'full' }])
  await reader.unmount()
})
