import type { RenderElement } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { Option } from '../../../types'
import type { InboxItem } from '../inbox/collect'
import { openCard } from '../view/inbox-card'
import { partsOf, startOf } from '../view/plan-text'
import { fitTexts, type LongText, shareOf } from '../workbench/room'
import { drawingPane } from './drawing-kit'
import { TREE, type TestEngine, type TestOn } from './fixtures'
import { formatQuestion } from '../inbox/store'
import { everyKind, OWNER_SCOPE, writtenElsewhere } from './inbox-cards-kit'
import { questionWith } from './questions-kit'
import { ask, type InboxUi, markdown, openReader, pressedKeys, shownPart, shownText } from './inbox-kit'
import { FOLDER } from './items-kit'
import { texts } from './session-kit'
import { cutLines, LIMIT, longProse, openWorkbench, undrawnSize, workbenchSession } from './workbench-kit'

const FINDING = `review:${FOLDER}:GENERAL-18:src/tz.rs:`
/** How many characters #81 measured in a pane with long texts open. */
const MEASURED = 138_297
const QUESTION = 'Which zone?'
/** How many options the held question has, so that the share of each text falls below the size of the first part of its body. */
const HELD_OPTIONS = 12
const READER = 'Cut here. The Reader shows it whole.'
const REVIEW = 'Cut here. The Review tab shows it whole.'

/** A question that has more to read than the Workbench has room for, and the text of a finding beside it. */
const LONG = { context: longProse('context', 45_000), options: ['a', 'b', 'c', 'd'].map(name => ({ label: name, detail: longProse(`detail-${name}`, 26_000) })) }
const LONG_FINDING = longProse('finding', 19_000)

/** The key of the card of the question `title`, by the button that opens it. */
async function cardOf(ui: InboxUi, title: string): Promise<string> {
  const open = (await ui.findAll({ type: 'Button' })).find(({ key = '', props }) => key.startsWith('open-q-') && String(props.label).includes(title))

  return open?.key?.slice('open-'.length) ?? ''
}

/** The Workbench with the question of the long texts open beside the long finding open in Review, and the element id of the question. */
async function crowded($: TestEngine, on: TestOn) {
  await workbenchSession($, on, LONG_FINDING)
  await ask($, QUESTION, LONG)

  const ui = await openWorkbench($)
  const id = await cardOf(ui, QUESTION)

  await ui.press({ key: `open-${id}` })
  await ui.press({ key: FINDING })

  return { ui, id }
}

/** An element that draws a text `times` over. */
function textElement(text: string, times = 1): RenderElement {
  return { type: 'Text', props: {}, children: Array<string>(times).fill(text) } as unknown as RenderElement
}

/** A long text drawn `times` over, of which what is drawn of it is kept when it is cut. */
function longText(id: string, text: string | null, size: number, times = 1): LongText {
  return { id, text, drawn: textElement(text ?? 'x'.repeat(size), times), redraw: async start => textElement(start, times), cut: drawn => drawn ?? textElement('left out') }
}

/** What each of these long texts draws in `room`, by its id. */
async function fitted(long: readonly LongText[], room: number): Promise<Record<string, string>> {
  const { texts: drawn } = await fitTexts(long, room)

  return Object.fromEntries([...drawn].map(([id, element]) => [id, (element as unknown as { children: string[] }).children.join('')]))
}

/** Expects that the engine drew all the Workbench holds: nothing left undrawn, what sends the answers and the hints. */
async function expectWhole(ui: InboxUi, keys = ['0', 'j', 'k', 'n', 'v', 'f', 'w'], hints = ['0: send', 'esc: leave']) {
  expect(await undrawnSize(ui)).toBe(0)
  expect(await ui.find({ key: 'send' })).toBeDefined()
  expect(await pressedKeys(ui)).toEqual(expect.arrayContaining(keys))
  expect(await texts(ui)).toEqual(expect.arrayContaining(hints))
}

test('with more text open than the engine draws, the send bar and the hints are drawn and each cut text says where it is whole', async ($, on) => {
  const [first = ''] = partsOf(LONG.context)
  const stored = [first, ...LONG.options.map(({ detail }) => detail), LONG_FINDING]
  const { ui } = await crowded($, on)
  const drawn = await markdown(ui)

  expect(stored.join('').length).toBeGreaterThan(MEASURED)
  await expectWhole(ui)
  expect(drawn.join('').length).toBeGreaterThan(LIMIT * 0.8)
  expect((await cutLines(ui)).sort()).toEqual([REVIEW, ...Array<string>(5).fill(READER)].sort())
  expect(drawn).toHaveLength(stored.length)
  expect(drawn.filter(text => !stored.some(whole => whole.startsWith(text)) || !text.endsWith('.\n\n'))).toEqual([])
  await ui.unmount()
})

test('Back and Next turn the same parts in a Workbench that cuts them as in the Reader', async ($, on) => {
  const parts = partsOf(LONG.context)
  const { ui, id } = await crowded($, on)

  expect(await shownPart(ui)).toBe(`part 1 of ${parts.length}`)
  await ui.press({ key: `next-${id}` })
  expect(await shownPart(ui)).toBe(`part 2 of ${parts.length}`)

  const context = (await markdown(ui)).find(text => text.includes('context'))

  expect(parts[1]?.startsWith(context ?? '?')).toBe(true)
  expect(context?.length).toBeLessThan(parts[1]?.length ?? 0)
  await ui.unmount()

  const reader = await openReader($)

  expect(await markdown(reader)).toContain(parts[1])
  expect(await cutLines(reader)).toEqual([])
  await reader.unmount()
})

test('an answer kept for the open item is drawn whole beside texts that are cut', async ($, on) => {
  const answer = `${'It is the zone of the server. '.repeat(160)}The end.`
  const { ui, id } = await crowded($, on)

  await ui.input({ key: `answer-${id}`, text: answer })
  await expectWhole(ui)
  expect(await shownText(ui)).toContain(`→ ${answer}`)
  await ui.unmount()
})

test('an answer of invisible characters, which draw as eight each, is cut though it has fewer characters than the limit', async ($, on) => {
  const { ui, id } = await crowded($, on)

  await ui.input({ key: `answer-${id}`, text: 'x\u200B'.repeat(9_900) })
  await expectWhole(ui)
  expect(await shownText(ui)).toContain('(cut here, the whole answer is kept and sent)')
  await ui.unmount()
})

/** The Workbench with the question `Q8`, held by another session, open; its options are `options` and its title is `title`. */
async function openHeld($: TestEngine, on: TestOn, options: Omit<Option, 'isRecommended'>[], title: string) {
  const { trace, ui: docked } = await everyKind($, on, {}, { holder: 's2', scope: OWNER_SCOPE })
  const question = questionWith(options.map(option => ({ ...option, isRecommended: false })), { id: 'Q8', text: title, context: LONG.context, askedAt: Date.parse('2026-12-10'), worktree: TREE })

  await writtenElsewhere($, trace, formatQuestion(question))
  await docked.unmount()

  const ui = await openWorkbench($)

  await ui.press({ key: `open-${await cardOf(ui, 'Which port')}` })

  return ui
}

/** Expects that the first part of the context is drawn whole and no detail of an option is drawn. */
async function expectBodyWithoutDetails(ui: InboxUi) {
  const [first = ''] = partsOf(LONG.context)
  const drawn = (await markdown(ui)).join('')

  expect(drawn).toContain(first)
  expect(drawn).not.toContain('detail-')
}

test('the option details of a held question take no room, so that its other texts are not cut for them', async ($, on) => {
  const ui = await openHeld($, on, LONG.options, 'Which port?')

  await expectBodyWithoutDetails(ui)
  expect(await undrawnSize(ui)).toBe(0)
  expect(await texts(ui)).toContain('esc: leave')
  expect(await cutLines(ui)).toEqual([])
  await ui.unmount()
})

test('in a Workbench over its room, the body of a held question is drawn whole, and its option details, which are not drawn, take no share', async ($, on) => {
  const options = Array.from({ length: HELD_OPTIONS }, (_, at) => ({ label: `o${at}`, detail: longProse(`detail-${at}`, 26_000) }))
  const ui = await openHeld($, on, options, `Which port ${'of them '.repeat(8_000)}?`)

  await expectBodyWithoutDetails(ui)
  await expectWhole(ui, ['0', 'j', 'k', 'v', 'f', 'w'], ['esc: leave'])
  expect(await shownText(ui)).toContain('cut here, the Reader shows it whole')
  expect(await cutLines(ui)).toEqual([])
  await ui.unmount()
})

test('a long text switched to Source is cut and drawn as source, not as Markdown, and says where it is whole', async ($, on) => {
  const { ui, id } = await crowded($, on)

  await ui.press({ key: `source-${id}` })
  await expectWhole(ui)
  expect(await cutLines(ui)).toContain(READER)
  expect((await markdown(ui)).filter(text => text.includes('The context names') || text.includes('detail-'))).toEqual([])
  expect((await texts(ui)).join('')).toContain('The context names the zone of a time')
  await ui.unmount()
})

test('a title and a kept answer longer than a pane draws are cut, and say so', async ($, on) => {
  const title = `Which zone ${'of them '.repeat(8_000)}?`

  await workbenchSession($, on)
  await ask($, title)

  const ui = await openWorkbench($)
  const id = await cardOf(ui, 'Which zone')

  await ui.press({ key: `open-${id}` })
  await expectWhole(ui)
  expect(await shownText(ui)).toContain('cut here, the Reader shows it whole')
  await ui.input({ key: `answer-${id}`, text: 'in UTC '.repeat(17_000) })
  await expectWhole(ui)
  expect(await shownText(ui)).toContain('(cut here, the whole answer is kept and sent)')
  await ui.unmount()
})

test('folded cards whose titles are longer together than a pane draws leave the send bar in reach', async ($, on) => {
  await workbenchSession($, on)

  for (let at = 0; at < 8; at++) await ask($, `Flag ${at} ${'or another '.repeat(700)}?`)

  const ui = await openWorkbench($)

  await expectWhole(ui)
  expect(await cardOf(ui, 'Flag 7')).not.toBe('')
  await ui.unmount()
})

test('texts that fit together are drawn whole, and nothing says that one is cut', async ($, on) => {
  const context = longProse('context', 19_000)

  await workbenchSession($, on, LONG_FINDING)
  await ask($, QUESTION, { context })

  const ui = await openWorkbench($)

  await ui.press({ key: `open-${await cardOf(ui, QUESTION)}` })
  await ui.press({ key: FINDING })
  expect((await markdown(ui)).map(text => text.trim())).toEqual(expect.arrayContaining([context.trim(), LONG_FINDING.trim()]))
  expect(await cutLines(ui)).toEqual([])
  await ui.unmount()
})

for (const { isCut, claim } of [{ isCut: false, claim: 'This is the exact text you approve:' }, { isCut: true, claim: 'This is only a piece of the text you approve:' }]) {
  test(`a plan to approve that is ${isCut ? 'cut is not' : 'whole is'} called the exact text`, async ($, on) => {
    const item = { key: 'r', kind: 'ready', title: 'Plan', meta: '', body: 'text', options: [], isExact: true, place: null, url: null, approves: { detail: 'plan.md' } } as unknown as InboxItem
    const shown = { item, id: 'r', card: 'r', draft: undefined }
    const look = { unfolded: { open: ['r'], parts: {} }, typed: '', texts: new Map(), columns: 40, bodyRows: 20, isReading: false, isExact: true, isCut }
    const ui = await drawingPane($, on).draw(48, elements => openCard(elements, shown, look, {} as never))
    const drawn = await shownText(ui)

    expect(drawn).toContain(claim)
    expect(drawn.includes('exact text')).toBe(!isCut)
    await ui.unmount()
  })
}

test('what a small text does not need goes to the long ones, and texts that fit have no limit', () => {
  expect(shareOf([10, 500, 400], 610)).toBe(300)
  expect(shareOf([10, 20], 30)).toBe(Infinity)
  expect(shareOf([10], 0)).toBe(0)
  expect(shareOf([10], -5)).toBe(0)
  expect(shareOf([], 0)).toBe(Infinity)
})

test('a text whose drawing is longer than itself is cut until its drawing fits', async () => {
  const { table = '' } = await fitted([longText('table', longProse('table', 4_000), 0, 5)], 2_000)

  expect(table.length).toBeGreaterThan(0)
  expect(table.length).toBeLessThanOrEqual(2_000)
})

test('code that does not fit is left out whole, and so is a text without any room', async () => {
  expect(await fitted([longText('code', null, 5_000), longText('text', 'short', 0)], 1_000)).toEqual({ code: 'left out', text: 'short' })
  expect(await fitted([longText('text', 'some words', 0)], 0)).toEqual({ text: 'left out' })
})

test('the start of a text ends between two blocks, and inside one only when no whole one fits', () => {
  expect(startOf('one\n\ntwo\n\nthree', 12)).toBe('one\n\ntwo\n\n')
  expect(startOf('one\n\n```\ntwo\n\nthree\n```\n', 18)).toBe('one\n\n')
  expect(startOf('x'.repeat(50), 20)).toBe('x'.repeat(20))
  expect(startOf('one', 20)).toBe('one')
  expect(startOf('', 20)).toBe('')
})
