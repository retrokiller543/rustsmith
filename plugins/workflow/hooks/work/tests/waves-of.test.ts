import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { wavesOf } from '../tasks/waves'

const wavesFor = (...lines: string[]) => wavesOf(parsePlan('p', lines.join('\n')).tasks)

test('a plan without tasks has no waves', () => {
  const waves = wavesFor()

  expect(waves).toEqual([])
})

test('a task waiting on another moves to the next wave, and the rest share the first', () => {
  const waves = wavesFor('- [ ] **T1 — Parse**', '- [ ] **T2 — Show** — depends on: T1', '- [ ] **T3 — Save**')

  expect(waves).toEqual([['T1', 'T3'], ['T2']])
})

test('a step waiting on a task moves its own task to the next wave, and the step is not a wave', () => {
  const waves = wavesFor(
    '- [ ] **T1 — Parse**',
    '- [ ] **T2 — Show**',
    '  - [ ] **T2.1 — Lexer** — depends on: T1',
  )

  expect(waves).toEqual([['T1'], ['T2']])
})

test('tasks waiting on each other in a circle share a last wave', () => {
  const waves = wavesFor('- [ ] **T1 — Parse** — depends on: T2', '- [ ] **T2 — Show** — depends on: T1')

  expect(waves).toEqual([['T1', 'T2']])
})

test('a wait on an ID the plan does not have is ignored', () => {
  const waves = wavesFor('- [ ] **T1 — Parse** — depends on: T9')

  expect(waves).toEqual([['T1']])
})

test('a wait on a step is a wait on the task the step belongs to', () => {
  const waves = wavesFor(
    '- [ ] **T1 — Parse**',
    '  - [ ] **T1.1 — Lexer**',
    '- [ ] **T2 — Show** — depends on: T1.1',
  )

  expect(waves).toEqual([['T1'], ['T2']])
})
