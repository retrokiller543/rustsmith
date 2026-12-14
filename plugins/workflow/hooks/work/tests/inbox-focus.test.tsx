import { expect, test } from 'claude-code/testing'

import { focusAmong, itemOfElement, readFocus, readSource, toggleSource } from '../inbox/focus'
import { idOf, keyOf, focusSession } from './focus-kit'

const IDS = ['Q1-aa', 'Q1-aa-bb', 'bb']

test('an element belongs to the item whose id it holds whole', () => {
  expect(itemOfElement('choice-Q1-aa-0', IDS)).toBe('Q1-aa')
  expect(itemOfElement('choice-Q1-aa-bb-12', IDS)).toBe('Q1-aa-bb')
  expect(itemOfElement('answer-Q1-aa-bb', IDS)).toBe('Q1-aa-bb')
  expect(itemOfElement('more-bb', IDS)).toBe('bb')
  expect(itemOfElement('undo-Q1-aa', IDS)).toBe('Q1-aa')
  expect(itemOfElement('seen-Q1-aa-bb', IDS)).toBe('Q1-aa-bb')
  expect(itemOfElement('back-bb', IDS)).toBe('bb')
  expect(itemOfElement('next-Q1-aa', IDS)).toBe('Q1-aa')
})

test('an element of no item, or of a prefix not loosely matched, belongs to none', () => {
  expect(itemOfElement('send', IDS)).toBeNull()
  expect(itemOfElement('answer-Q1', IDS)).toBeNull()
  expect(itemOfElement('choice-Q1-aa-x', IDS)).toBeNull()
  expect(itemOfElement('more-Q1-aa-0', IDS)).toBeNull()
  expect(itemOfElement('undo-Q1', IDS)).toBeNull()
})

test('the focus falls to the first item when its own is gone, and to none when none are left', () => {
  expect(focusAmong('b', ['a', 'b'])).toBe('b')
  expect(focusAmong('gone', ['a', 'b'])).toBe('a')
  expect(focusAmong(7, ['a', 'b'])).toBe('a')
  expect(focusAmong('a', [])).toBeNull()
})

test('moving the ring onto an element of an item gives the item the focus once, and onto `send` leaves it', async () => {
  const { focused, moveTo } = focusSession()

  await moveTo(`answer-${idOf('Q2')}`)
  await moveTo(`choice-${idOf('Q2')}-0`)
  await moveTo('send')
  await moveTo(undefined)
  await moveTo(`more-${idOf('Q1')}`)

  expect(focused()).toEqual([keyOf('Q2'), keyOf('Q1')])
})

test('an element of the second of two items sharing a key gives its own card the focus', async () => {
  const { focused, moveTo } = focusSession(['Q1', 'Q1'])

  await moveTo(`answer-${idOf('Q1')}-2`)

  expect(focused()).toEqual([`${keyOf('Q1')}-2`])
})

test('every move of the ring is handed on as it came', async () => {
  const { moveTo, handed } = focusSession()

  await moveTo(`answer-${idOf('Q1')}`)
  await moveTo('send')

  expect(handed).toEqual([
    { requestId: 'workflow-work', element: `answer-${idOf('Q1')}` },
    { requestId: 'workflow-work', element: 'send' },
  ])
})

test('toggling an item shows it as source, and toggling it again takes it out', async () => {
  const { $ } = focusSession()

  await toggleSource($, 'a')
  await toggleSource($, 'b')

  expect(await readSource($)).toEqual(['a', 'b'])

  await toggleSource($, 'a')

  expect(await readSource($)).toEqual(['b'])
})

test('a stored source that is no list reads as none, and one of mixed entries keeps the strings, and toggling works from both', async () => {
  const none = focusSession(['Q1'], { source: 'a' })
  const mixed = focusSession(['Q1'], { source: [1, 'a', null] })

  expect(await readSource(none.$)).toEqual([])
  expect(await readSource(mixed.$)).toEqual(['a'])
  await toggleSource(none.$, 'b')
  await toggleSource(mixed.$, 'b')
  expect(await readSource(none.$)).toEqual(['b'])
  expect(await readSource(mixed.$)).toEqual(['a', 'b'])
})

test('the focus read back is the stored one while its item is left, else the first key, and none without keys', async () => {
  const stored = focusSession(['Q1'], { focus: 'b' })
  const empty = focusSession()

  expect(await readFocus(stored.$, ['a', 'b'])).toBe('b')
  expect(await readFocus(stored.$, ['a', 'c'])).toBe('a')
  expect(await readFocus(empty.$, ['a', 'b'])).toBe('a')
  expect(await readFocus(empty.$, [])).toBeNull()
})

test('after the ring moves onto an item, its key is the focus read back', async () => {
  const { $, moveTo } = focusSession()

  await moveTo(`answer-${idOf('Q2')}`)

  expect(await readFocus($, [keyOf('Q1'), keyOf('Q2')])).toBe(keyOf('Q2'))
})

for (const tab of ['work', 'tasks', 'review']) {
  test(`the ring moving onto an element of an item is ignored while the ${tab} tab is drawn in the dock`, async () => {
    const { focused, moveTo, handed } = focusSession(['Q1', 'Q2'], { tab })

    await moveTo(`answer-${idOf('Q2')}`)

    expect(focused()).toEqual([])
    expect(handed).toHaveLength(1)
  })
}
