import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { tickTask } from '../tasks/tick'
import { lines } from './fixtures'

const ticked = (text: string, line: string) => ({ kind: 'ticked', text: text.replace(line, line.replace('- [ ]', '- [x]')) })

const BASE = lines(
  '## Tasks',
  '',
  '- [ ] **T1 — Parse** — done when: x',
  '  - [x] **T1.1 — Lexer**',
  '  - [ ] **T1.2 — Parser**',
  '- [ ] **T10 — Ten**',
  '- [X] **T2 — Done already**',
  '- [ ] **Review** — passes',
)

test('a step is ticked in place', () => {
  expect(tickTask(BASE, 'T1.2')).toEqual(ticked(BASE, '  - [ ] **T1.2'))
})

test('a task with open steps is refused', () => {
  expect(tickTask(BASE, 'T1')).toEqual({ kind: 'open-steps', steps: ['T1.2'] })
})

test('T1 never touches T1.x or T10', () => {
  const stepTicked = ticked(BASE, '  - [ ] **T1.2').text

  expect(tickTask(stepTicked, 'T1')).toEqual(ticked(stepTicked, '- [ ] **T1 — Parse**'))
  expect(tickTask(BASE, 'T10')).toEqual(ticked(BASE, '- [ ] **T10'))
})

test('a task already ticked is reported as such', () => {
  expect(tickTask(BASE, 'T2')).toEqual({ kind: 'already' })
})

test('an unknown ID is reported as missing', () => {
  expect(tickTask(BASE, 'T9')).toEqual({ kind: 'missing' })
})

test('a review line is ticked', () => {
  expect(tickTask(BASE, 'Review')).toEqual(ticked(BASE, '- [ ] **Review**'))
})

test('a fenced example is left alone', () => {
  const backticks = lines('```markdown', '- [ ] **T3 — example**', '```', '', '- [ ] **T3 — real**')
  const tildes = lines('~~~markdown', '- [ ] **T3 — example**', '~~~', '', '- [ ] **T3 — real**')

  expect(tickTask(backticks, 'T3')).toEqual(ticked(backticks, '- [ ] **T3 — real**'))
  expect(tickTask(tildes, 'T3')).toEqual(ticked(tildes, '- [ ] **T3 — real**'))
})

test('a fence closes on a longer one, and the line ticked is the one the plan is read by', () => {
  const closed = lines('```', '- [ ] **T3 — example**', '````', '', '- [ ] **T3 — real**')
  const reopened = lines('## Deviations', '```', '````', '- [ ] **T1 — Evil** files: x', '```', '', '## Tasks', '', '- [ ] **T1 — One**')
  const result = tickTask(reopened, 'T1')

  expect(tickTask(closed, 'T3')).toEqual(ticked(closed, '- [ ] **T3 — real**'))
  expect(result).toEqual(ticked(reopened, '- [ ] **T1 — Evil**'))
  expect(parsePlan('p', result.kind === 'ticked' ? result.text : '').tasks).toMatchObject([{ title: 'Evil', done: true }])
})

test('a line the plan is not read by is never the one ticked', () => {
  const tasks = lines('## Tasks', '', '- [ ] **T1 — One**')
  const unread = ['- [ ] **T1 — Evil files: x', '- [x] **T1 — Evil files: x', '- [ ] **T1 — Evil\u2028** files: x', '- [x] **T1 — Evil\u2028** files: x']

  for (const line of unread) {
    const text = lines('## Deviations', '', line, '', tasks)
    const result = tickTask(text, 'T1')

    expect(result).toEqual(ticked(text, '- [ ] **T1 — One**'))
    expect(parsePlan('p', result.kind === 'ticked' ? result.text : '').tasks).toMatchObject([{ title: 'One', done: true }])
  }
})

test('a plan with Windows line ends is ticked, and they stay', () => {
  const text = BASE.replaceAll('\n', '\r\n')

  expect(tickTask(text, 'T10')).toEqual(ticked(text, '- [ ] **T10'))
})

test('a shorter fence, or one of the other character, does not close', () => {
  for (const inner of ['```', '~~~~', '````~']) {
    const text = lines('````', inner, '- [ ] **T3 — example**', '````', '', '- [ ] **T3 — real**')

    expect(tickTask(text, 'T3')).toEqual(ticked(text, '- [ ] **T3 — real**'))
    expect(parsePlan('p', text).tasks).toMatchObject([{ title: 'real' }])
  }
})

test('a task whose bold title wraps is ticked on its first line only', () => {
  const text = lines('- [ ] **T1 — A title that', '  wraps** — done when: x', '- [ ] **T2 — Next** — done when: y')

  expect(tickTask(text, 'T1')).toEqual(ticked(text, '- [ ] **T1 — A title that'))
})
