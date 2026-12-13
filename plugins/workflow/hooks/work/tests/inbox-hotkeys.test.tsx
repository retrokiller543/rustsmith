import { expect, test } from 'claude-code/testing'

import { collectInbox, type InboxItem } from '../inbox/collect'
import { actionsOn } from '../inbox/pane'
import type { ReadyPlan } from '../items/model'
import { shownItems, slug } from '../view/inbox'
import type { Shown } from '../view/inbox-card'
import { NO_FORGE, ROOT, TREE, type TestEngine, type TestOn } from './fixtures'
import { focusSession, open as question } from './focus-kit'
import { stateHolds } from './inbox-cards-kit'
import { askedFlags, askedTab, hotkeys, listed, markdown, mountInbox, openCard, pick, requestHost, shownPart, shownText, THREE_PARTS } from './inbox-kit'
import { manualReview, RECORDS } from './remembered-kit'

/** The element id of the card of question `at`. */
function idOf(at: number): string {
  return slug(`q:${ROOT}:Q${at}`)
}

/** Lets what a control started, which nothing waits for, come to its end. */
async function settled() {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}

/** Moves the person's focus ring of the mounted tab onto an element. */
async function moveRing($: TestEngine, element: string) {
  await $.ui.focus({ component: 'Pane', requestId: 'workflow-inbox', element, plugin: 'workflow', origin: { kind: 'person' } } as never)
}

test('the hint line names the keys that work, and only while the pane has the keyboard', async ($, on) => {
  const { ui } = await askedFlags($, on, 3, { isFocused: true })
  const hints = (await ui.findAll({ type: 'Button' })).filter(button => button.key?.startsWith('hint-')).map(button => `${button.props.hotkey} ${button.props.label}`)

  expect(hints).toEqual(['j next', 'k previous', 'n note'])
  expect(await shownText(ui)).toContain('1-2: choose\n0: send')
  await ui.unmount()

  const idle = await mountInbox($, { isFocused: false })

  expect(await idle.find({ key: 'hint-next' })).toBeUndefined()
  expect(await shownText(idle)).not.toContain('0: send')
  await idle.unmount()
})

test('the hint line leaves out the keys of an answer while a notice is open', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which port?']], { host: requestHost([{ number: 12, kind: 'fix', summary: 'typo fixed', at: 'then' }]), isFocused: true })
  const hints = async () => ({ keys: (await hotkeys(ui)).filter(hotkey => /^[a-z]/.test(hotkey)), sends: (await shownText(ui)).includes('0: send') })

  expect(await hints()).toEqual({ keys: ['j: next', 'k: previous', 'n: note'], sends: true })
  await ui.press({ key: 'hint-next' })
  expect(await hints()).toEqual({ keys: ['j: next', 'k: previous'], sends: false })
  await ui.unmount()
})

test('j and k open the next and the previous item, and stop at the ends', async ($, on) => {
  const { ui } = await askedFlags($, on, 3, { isFocused: true })
  const opened: (string | undefined)[] = [await openCard(ui)]

  for (const key of ['hint-previous', 'hint-next', 'hint-next', 'hint-next', 'hint-previous']) {
    await ui.press({ key })
    opened.push(await openCard(ui))
  }

  expect(opened).toEqual([1, 1, 2, 3, 3, 2].map(idOf))
  await ui.unmount()
})

/** An item of the tab made from an open question `id`, with `extra` set on it. */
function itemOf(id: string, extra: Partial<InboxItem> = {}): InboxItem {
  return { ...collectInbox({ next: 3, open: [question(id)] })[0], ...extra } as InboxItem
}

test('the ring goes to the title on j and k, to the field on n, and to the first control of an item that is opened', async () => {
  const { $, rings } = focusSession()
  const items = [itemOf('Q1'), itemOf('Q2', { options: [{ label: 'a', detail: '', isRecommended: false }] }), itemOf('Q3', { kind: 'done' })]
  const shown = shownItems(items, [])
  const [first, second, third] = shown.map(one => one.id)
  const actions = actionsOn($, shown, shown[1])

  for (const act of [() => actions.move(1), () => actions.move(-1), actions.write, ...shown.map(one => () => actions.open(one))]) {
    act()
    await settled()
  }

  expect(rings).toEqual([`open-${third}`, `open-${first}`, `answer-${second}`, `answer-${first}`, `choice-${second}-0`, `seen-${third}`])
})

test('opening a plan puts the ring on its Read button', async () => {
  const { $, rings } = focusSession()
  const plan: ReadyPlan = { repo: ROOT, slug: 'csv', digest: 'abc', title: 'CSV export', detail: '', text: '# CSV' }
  const [one] = shownItems([itemOf('Q1', { approves: plan })], [])

  actionsOn($, [one as Shown], one).open(one as Shown)
  await settled()
  expect(rings).toEqual([`more-${one?.id}`])
})

test('the ring of the person moving onto an item opens it on the mounted tab, and onto Send leaves it', async ($, on) => {
  const { ui } = await askedFlags($, on, 3, { isFocused: true })

  await moveRing($, `open-${idOf(3)}`)
  expect(await openCard(ui)).toBe(idOf(3))
  await moveRing($, 'send')
  expect(await openCard(ui)).toBe(idOf(3))
  await moveRing($, `open-${idOf(2)}`)
  expect(await openCard(ui)).toBe(idOf(2))
  await ui.unmount()
})

test('an answer keeps its card open, and a tab without a focus opens the first item that has none', async ($, on) => {
  stateHolds(on, 'drafts', [{ key: `q:${ROOT}:Q1`, choice: '--tz', note: '' }])

  const { ui } = await askedFlags($, on, 3, { isFocused: true })

  expect(await openCard(ui)).toBe(idOf(2))
  await pick(ui, `q:${ROOT}:Q2`, 0)
  expect(await openCard(ui)).toBe(idOf(2))
  await ui.unmount()
})

for (const [what, held] of [['of an item that is gone', 'q:gone'], ['that is no key', 7]] as const) {
  test(`a stored focus ${what} opens the first item`, async ($, on) => {
    stateHolds(on, 'focus', held)

    const { ui } = await askedFlags($, on, 3, { isFocused: true })

    expect(await openCard(ui)).toBe(idOf(1))
    await ui.unmount()
  })
}

/** The tab open on two findings of one rule in one file that read the same on one line, and so share a key, and on a question; the element ids of the cards. */
async function twoAlike($: TestEngine, on: TestOn, texts: readonly [string, string]) {
  const review = manualReview('')
  const results = texts.flatMap(text => review.results.map(result => ({ ...result, text })))
  const files = { [`${RECORDS}/review.json`]: JSON.stringify({ ...review, results }) }
  const { ui } = await askedTab($, on, [['Flag?', { worktree: TREE }]], { host: { commands: NO_FORGE, files }, isFocused: true })
  const [first = '', second = '', third = ''] = (await listed(ui)).map(item => item.id)

  return { ui, first, second, third }
}

test('two findings that share a key each open with their own text, by j and k as by a press, and share their answer', async ($, on) => {
  const texts = ['Does the retry path need a test?\n\n- one of `retry()`', 'Does the retry path need a test?\n- one of `retry()`'] as const
  const { ui, first, second, third } = await twoAlike($, on, texts)
  const seen: unknown[] = []
  const look = async () => {
    const keys = (await hotkeys(ui)).map(hotkey => hotkey.split(':')[0])

    expect(new Set(keys).size).toBe(keys.length)
    seen.push([await openCard(ui), ...(await markdown(ui))])
  }

  await look()

  for (const key of ['hint-next', 'hint-next', 'hint-previous', 'hint-previous', `open-${second}`]) {
    await ui.press({ key })
    await look()
  }

  expect(seen).toEqual([[first, texts[0]], [second, texts[1]], [third], [second, texts[1]], [first, texts[0]], [second, texts[1]]])
  await ui.press({ key: `choice-${second}-1` })
  expect(await openCard(ui)).toBe(second)
  expect((await ui.find({ key: `open-${first}` }))?.text).toMatch(/^✓ .* ignore$/)
  await ui.unmount()
})

test('a part turned to on one of two findings that share a key leaves the other at its first part', async ($, on) => {
  const { ui, first, second } = await twoAlike($, on, [THREE_PARTS, THREE_PARTS.replace('\n', '\n\n')])

  await ui.press({ key: `open-${second}` })
  await ui.press({ key: `next-${second}` })
  expect(await openCard(ui)).toBe(second)
  expect(await shownPart(ui)).toBe('part 2 of 3')
  await ui.press({ key: `open-${first}` })
  expect(await shownPart(ui)).toBe('part 1 of 3')
  await ui.unmount()
})
