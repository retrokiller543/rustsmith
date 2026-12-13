import { expect, test } from 'claude-code/testing'

import { cellsOf } from '../view/cells'
import { slug } from '../view/inbox'
import { keptGate } from './gate-kit'
import { BRANCH, fakeHost, NO_FORGE, REQUEST, ROOT, type TestEngine, type TestOn, TREE } from './fixtures'
import { CONSENT_KEY, everyKind, GATE_ROW_KEY, HANDOFF_KEY, HELD_KEY, MANUAL_KEY, mountInbox, PLAN_QUESTION_KEY, QUESTION_KEY, stateHolds } from './inbox-cards-kit'
import { ask, headings, openInbox, openItem, shownText, titles } from './inbox-kit'
import { RECORDS } from './remembered-kit'
import { startSession } from './session-kit'

/** Characters a pane is refused over, or that draw as nothing: an escape, a turn of the text and an image cell. */
const ODD = '\u001B[8m‮\u{10EEEE}'
const Q1 = `q:${ROOT}:Q1`

test('a tab with nothing on it says so, and has no buttons', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const ui = await mountInbox($, { isFocused: true })

  expect(await shownText(ui)).toBe('Nothing needs you right now.')
  expect(await ui.findAll({ type: 'Button' })).toEqual([])
  await ui.unmount()
})

test('a question with no context and no options is its title and the answer field', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await ask($, 'Which port?')
  await openInbox($).then(ui => ui.unmount())

  const ui = await mountInbox($, { isFocused: true })

  expect(await ui.findAll({ type: 'Markdown' })).toEqual([])
  expect(await ui.find({ key: `choice-${slug(Q1)}-0` })).toBeUndefined()
  expect((await ui.findAll({ type: 'Input' })).map(input => input.key)).toEqual([`answer-${slug(Q1)}`])
  expect(await shownText(ui)).not.toContain('choose')
  await ui.unmount()
})

for (const columns of [48, 28, 24]) {
  test(`every kind of card opens in a pane of ${columns} columns, with headings as wide as the pane`, async ($, on) => {
    const { ui, planKey } = await everyKind($, on)

    await ui.unmount()

    const narrow = await mountInbox($, { columns, isFocused: true })
    const rules = (await narrow.findAll({ type: 'Text', text: / · \d+ ─+$/ })).map(text => cellsOf(text.text))

    expect(await headings(narrow)).toHaveLength(3)
    expect(rules.every(cells => cells <= columns)).toBe(true)

    for (const key of [planKey, CONSENT_KEY, HELD_KEY, GATE_ROW_KEY, MANUAL_KEY, QUESTION_KEY, PLAN_QUESTION_KEY, HANDOFF_KEY]) {
      await openItem(narrow, key)
      expect((await narrow.find({ key: `card-${slug(key)}` }))?.props.borderStyle).toBe('bold')
      expect(await titles(narrow)).toHaveLength(10)
    }

    await narrow.unmount()
  })
}

test('an option too wide for a narrow card is listed whole under the buttons', async ($, on) => {
  const label = 'Keep the old flag for one more release'

  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await ask($, 'Which?', { options: [label, 'Drop'] })
  await openInbox($).then(ui => ui.unmount())

  const ui = await mountInbox($, { columns: 28 })

  expect(await shownText(ui)).toContain(`1 ${label}`)
  expect(await shownText(ui)).not.toContain('2 Drop')
  await ui.unmount()
})

test('characters the engine refuses in a title, an option, a context, a draft or an answer leave the tab drawn', async ($, on) => {
  const pending = [{ number: 12, id: 'a', kind: 'reply', summary: `odd${ODD}`, draft: `body${ODD}`, files: [] }]

  stateHolds(on, 'drafts', [{ key: Q1, choice: null, note: `note${ODD}` }])
  fakeHost(on, { commands: NO_FORGE, files: { [REQUEST]: JSON.stringify({ pulls: [{ number: 12, branch: BRANCH, worktree: TREE }], handledThrough: 0, pending }) } })
  await startSession($)
  await ask($, `title${ODD}`, { context: `context${ODD}`, options: [{ label: `label${ODD}`, detail: `detail${ODD}` }] })

  const ui = await openInbox($)

  await openItem(ui, Q1)

  const [, title] = await titles(ui)
  const drawn = `${await shownText(ui)}${(await titles(ui)).join('')}`

  expect(title).toContain('⟨U+10EEEE⟩')
  expect(drawn).toContain('→ note')
  expect(drawn).not.toMatch(/[\u001B\u{10EEEE}]/u)
  await ui.unmount()
})

test('what the previous version stored still reads: an unfolded item, and a draft that is a plain string', async ($, on) => {
  stateHolds(on, 'expanded', [Q1])
  stateHolds(on, 'drafts', [{ key: Q1, answer: '8080' }])
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)
  await ask($, 'Which port?', { context: 'It must be free.' })

  const ui = await openInbox($)

  expect(await shownText(ui)).toContain('It must be free.')
  expect(await shownText(ui)).toContain('→ 8080')
  await ui.unmount()
})

/** The title and the Markdown of the open card of a gate row that waits for a decision on `finding`. */
async function gateCardOf($: TestEngine, on: TestOn, finding: string) {
  const text = JSON.stringify({ version: 1, kind: 'code', head: 'abc', fingerprint: 'f', at: 'then', state: 'ledger', rows: [{ id: 'F1', finding, disposition: 'needs-decision', verification: null }] })

  fakeHost(on, { commands: NO_FORGE, files: { [`${RECORDS}/gate.json`]: text }, store: await keptGate(text) })
  await startSession($)

  const ui = await openInbox($)
  const [title = ''] = await titles(ui)
  const bodies = (await ui.findAll({ type: 'Markdown' })).map(drawn => drawn.props.text)

  await ui.unmount()

  return { title, bodies }
}

test('a long finding of a gate is a brief title without markup, and whole in the body as it was written', async ($, on) => {
  const finding = `GENERAL-2 src/tz.rs:88 \`flush()\` drops the error${' of every write that came before it'.repeat(15)}. Return it from \`close()\` instead.`
  const { title, bodies } = await gateCardOf($, on, finding)

  expect(title).toMatch(/^F1 GENERAL-2 src\/tz\.rs:88 flush\(\) drops the error .*…$/)
  expect(cellsOf(title)).toBeLessThanOrEqual(103)
  expect(bodies).toEqual([finding])
})

test('a short finding of a gate is in the body too when its title lost a mark', async ($, on) => {
  const finding = '`src/**` and `lib/**` are skipped'

  expect((await gateCardOf($, on, finding)).bodies).toEqual([finding])
})

test('a short finding of a gate without a mark is only in the title', async ($, on) => {
  expect(await gateCardOf($, on, 'error lost')).toEqual({ title: 'F1 error lost', bodies: [] })
})

for (const { what, draft, start } of [{ what: 'a held fix', draft: null, start: '' }, { what: 'a held fix with a draft', draft: 'Split in two.', start: 'held fix · ' }]) {
  test(`${what} names each of its many files in the open card at 48 columns, and one line of them once it is folded`, async ($, on) => {
    const files = Array.from({ length: 12 }, (_, at) => `src/parser/module_${at}.rs`)
    const pending = [{ number: 12, id: 'a', kind: 'fix', summary: 'split the parser', draft, files }]

    fakeHost(on, { commands: NO_FORGE, files: { [REQUEST]: JSON.stringify({ pulls: [{ number: 12, branch: BRANCH, worktree: TREE }], handledThrough: 0, pending }) } })
    await startSession($)
    await ask($, 'Which port?')
    await openInbox($).then(ui => ui.unmount())

    const ui = await mountInbox($, { columns: 48 })
    const line = async () => await ui.find({ type: 'Text', text: /files: / })

    expect((await line())?.text).toContain(`${start}files: ${files.join(', ')}`)
    expect((await line())?.props.wrap ?? 'wrap').toBe('wrap')
    await openItem(ui, Q1)
    expect((await line())?.props.wrap).toBe('truncate-end')
    await ui.unmount()
  })
}
