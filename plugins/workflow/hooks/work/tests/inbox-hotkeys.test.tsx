import { expect, test } from 'claude-code/testing'

import { collectInbox, type InboxItem } from '../inbox/collect'
import { actionsOn } from '../inbox/pane'
import { shownItems, slug } from '../view/inbox'
import { fakeHost, NO_FORGE, ROOT, TREE, type TestEngine, type TestOn } from './fixtures'
import { focusSession, open as question } from './focus-kit'
import { mountInbox, stateHolds } from './inbox-cards-kit'
import { ask, type InboxUi, openInbox, openItem, pick, shownText } from './inbox-kit'
import { manualReview, RECORDS } from './remembered-kit'
import { startSession } from './session-kit'

const OPTIONS = ['--tz', '--zone']

/** The element id of the card of question `at`. */
function idOf(at: number): string {
  return slug(`q:${ROOT}:Q${at}`)
}

/** Three questions asked and the tab open on them with the keyboard. */
async function threeAsked($: TestEngine, on: TestOn) {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)

  for (const at of [1, 2, 3]) await ask($, `Flag ${at}?`, { options: OPTIONS })

  await openInbox($).then(ui => ui.unmount())

  return mountInbox($, { isFocused: true })
}

/** Lets what a control started, which nothing waits for, come to its end. */
async function settled() {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}

/** The id of the open card. */
async function openCardOf(ui: InboxUi): Promise<string | undefined> {
  return (await ui.findAll({ type: 'Box' })).find(box => box.key?.startsWith('card-') && box.props.borderStyle === 'bold')?.key?.slice('card-'.length)
}

/** Moves the person's focus ring of the mounted tab onto an element. */
async function moveRing($: TestEngine, element: string) {
  await $.ui.focus({ component: 'Pane', requestId: 'workflow-inbox', element, plugin: 'workflow', origin: { kind: 'person' } } as never)
}

test('the hint line names the keys that work, and only while the pane has the keyboard', async ($, on) => {
  const ui = await threeAsked($, on)
  const hints = (await ui.findAll({ type: 'Button' })).filter(button => button.key?.startsWith('hint-')).map(button => `${button.props.hotkey} ${button.props.label}`)

  expect(hints).toEqual(['j next', 'k previous', 'n note'])
  expect(await shownText(ui)).toContain('1-2: choose\n0: send')
  await ui.unmount()

  const idle = await mountInbox($, { isFocused: false })

  expect(await idle.find({ key: 'hint-next' })).toBeUndefined()
  expect(await shownText(idle)).not.toContain('0: send')
  await idle.unmount()
})

test('j and k open the next and the previous item, and stop at the ends', async ($, on) => {
  const ui = await threeAsked($, on)
  const opened: (string | undefined)[] = [await openCardOf(ui)]

  for (const key of ['hint-previous', 'hint-next', 'hint-next', 'hint-next', 'hint-previous']) {
    await ui.press({ key })
    opened.push(await openCardOf(ui))
  }

  expect(opened).toEqual([1, 1, 2, 3, 3, 2].map(idOf))
  await ui.unmount()
})

test('the ring goes to the title on j and k, to the field on n, and to the first control of an item that is opened', async () => {
  const { $, rings } = focusSession()
  const item = (id: string, extra: Partial<InboxItem> = {}) => ({ ...collectInbox({ next: 3, open: [question(id)] })[0], ...extra }) as InboxItem
  const items = [item('Q1'), item('Q2', { options: [{ label: 'a', detail: '', isRecommended: false }] }), item('Q3', { kind: 'done' })]
  const shown = shownItems(items, [])
  const [first, second, third] = shown.map(one => one.id)
  const actions = actionsOn($, shown, shown[1])

  for (const act of [() => actions.move(1), () => actions.move(-1), actions.write, ...items.map(one => () => actions.open(one))]) {
    act()
    await settled()
  }

  expect(rings).toEqual([`open-${third}`, `open-${first}`, `answer-${second}`, `answer-${first}`, `choice-${second}-0`, `seen-${third}`])
})

test('the ring of the person moving onto an item opens it on the mounted tab, and onto Send leaves it', async ($, on) => {
  const ui = await threeAsked($, on)

  await moveRing($, `open-${idOf(3)}`)
  expect(await openCardOf(ui)).toBe(idOf(3))
  await moveRing($, 'send')
  expect(await openCardOf(ui)).toBe(idOf(3))
  await moveRing($, `open-${idOf(2)}`)
  expect(await openCardOf(ui)).toBe(idOf(2))
  await ui.unmount()
})

test('an answer keeps its card open, and a tab without a focus opens the first item that has none', async ($, on) => {
  stateHolds(on, 'drafts', [{ key: `q:${ROOT}:Q1`, choice: '--tz', note: '' }])

  const ui = await threeAsked($, on)

  expect(await openCardOf(ui)).toBe(idOf(2))
  await pick(ui, `q:${ROOT}:Q2`, 0)
  expect(await openCardOf(ui)).toBe(idOf(2))
  await ui.unmount()
})

for (const [what, held] of [['of an item that is gone', 'q:gone'], ['that is no key', 7]] as const) {
  test(`a stored focus ${what} opens the first item`, async ($, on) => {
    stateHolds(on, 'focus', held)

    const ui = await threeAsked($, on)

    expect(await openCardOf(ui)).toBe(idOf(1))
    await ui.unmount()
  })
}

test('two findings that share a key are opened as one, and j goes on past both', async ($, on) => {
  const review = manualReview('does the retry path need a test?')

  fakeHost(on, { commands: NO_FORGE, files: { [`${RECORDS}/review.json`]: JSON.stringify({ ...review, results: [...review.results, ...review.results] }) } })
  await startSession($)
  await ask($, 'Flag?', { worktree: TREE })
  await openInbox($).then(ui => ui.unmount())

  const ui = await mountInbox($, { isFocused: true })
  const first = await openCardOf(ui)
  const keys = (await ui.findAll({ type: 'Button' })).map(button => button.key).filter(key => key?.startsWith('open-'))

  expect(new Set(keys).size).toBe(3)
  expect((await ui.findAll({ type: 'Box' })).filter(box => box.props.borderStyle === 'bold')).toHaveLength(1)
  await ui.press({ key: 'hint-next' })
  expect(await openCardOf(ui)).toBe(slug(`q:${TREE}:Q1`))
  await ui.press({ key: 'hint-previous' })
  expect(await openCardOf(ui)).toBe(first)
  await ui.unmount()
})
