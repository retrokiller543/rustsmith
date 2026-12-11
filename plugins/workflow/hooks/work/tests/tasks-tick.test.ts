import { expect, test } from 'claude-code/testing'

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
