import { expect, test } from 'claude-code/testing'

import { focusAmong, itemOfElement, toggled } from '../inbox/focus'
import { idOf, focusSession } from './focus-kit'

const IDS = ['Q1-aa', 'Q1-aa-bb', 'bb']

test('an element belongs to the item whose id it holds whole', () => {
  expect(itemOfElement('short-Q1-aa-0', IDS)).toBe('Q1-aa')
  expect(itemOfElement('short-Q1-aa-bb-12', IDS)).toBe('Q1-aa-bb')
  expect(itemOfElement('answer-Q1-aa-bb', IDS)).toBe('Q1-aa-bb')
  expect(itemOfElement('more-bb', IDS)).toBe('bb')
})

test('an element of no item, or of a prefix not loosely matched, belongs to none', () => {
  expect(itemOfElement('send', IDS)).toBeNull()
  expect(itemOfElement('answer-Q1', IDS)).toBeNull()
  expect(itemOfElement('short-Q1-aa-x', IDS)).toBeNull()
  expect(itemOfElement('more-Q1-aa-0', IDS)).toBeNull()
})

test('the focus falls to the first item when its own is gone, and to none when none are left', () => {
  expect(focusAmong('b', ['a', 'b'])).toBe('b')
  expect(focusAmong('gone', ['a', 'b'])).toBe('a')
  expect(focusAmong(7, ['a', 'b'])).toBe('a')
  expect(focusAmong('a', [])).toBeNull()
})

test('an item toggles as source and back, and a stored value of another shape reads as none', () => {
  expect(toggled(['a'], 'b')).toEqual(['a', 'b'])
  expect(toggled(['a', 'b'], 'a')).toEqual(['b'])
  expect(toggled('a', 'b')).toEqual(['b'])
  expect(toggled([1, 'a'], 'b')).toEqual(['a', 'b'])
})

test('moving the ring onto an element of an item gives the item the focus once, and onto `send` leaves it', async () => {
  const { moveTo, writes } = focusSession()

  await moveTo(`answer-${idOf('Q2')}`)
  await moveTo(`short-${idOf('Q2')}-0`)
  await moveTo('send')
  await moveTo(undefined)
  await moveTo(`more-${idOf('Q1')}`)

  expect(writes).toEqual([idOf('Q2'), idOf('Q1')])
})

test('every move of the ring is handed on as it came', async () => {
  const { moveTo, handed } = focusSession()

  await moveTo(`answer-${idOf('Q1')}`)
  await moveTo('send')

  expect(handed).toEqual([
    { requestId: 'workflow-inbox', element: `answer-${idOf('Q1')}` },
    { requestId: 'workflow-inbox', element: 'send' },
  ])
})
