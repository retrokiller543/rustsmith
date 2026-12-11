import { expect, test } from 'claude-code/testing'

import { openQuestions, parsePlan, splitQuestion } from '../plan'

const plan = (...lines: string[]) => ['# P', '', '## Open questions', '', ...lines, '', '## Tasks', '', '- [ ] **T1 — x**'].join('\n')

test('a question that wraps over several lines is read whole', () => {
  const text = plan(
    '- **Select-all scope** (user). Does select-all cover only the current page,',
    '  or every matching row?',
    '- **Pagination** (user):',
    '  - numbered pages',
    '  - or previous and next',
    '',
    '  Which one?',
  )

  expect(openQuestions(text)).toEqual([
    '**Select-all scope** (user). Does select-all cover only the current page, or every matching row?',
    '**Pagination** (user): - numbered pages - or previous and next Which one?',
  ])
})

test('a question answered or struck through on a later line is settled', () => {
  const text = plan(
    '- **Rows that disappear** (user), once filtered out.',
    '  Answered: keep them.',
    '- ~~**The optional peer** (user), which was',
    '  agreed already~~',
  )

  expect(openQuestions(text)).toEqual([])
})

test('"None" and text outside a bullet are not questions', () => {
  expect(openQuestions(plan('None.'))).toEqual([])
  expect(openQuestions(plan('- None'))).toEqual([])
  expect(openQuestions(plan('- Keep the flag?', '', 'A note about the list.'))).toEqual(['Keep the flag?'])
})

test('an example inside a fenced code block is neither a question nor a task', () => {
  const text = [
    '# P',
    '',
    '## Approach',
    '',
    '```markdown',
    '## Open questions',
    '',
    '- **Q4**: Does select-all cover only the current page?',
    '- [ ] **T9 — example task**',
    '```',
    '',
    '## Open questions',
    '',
    '- Stack on #19?',
    '',
    '## Tasks',
    '',
    '- [ ] **T1 — x**',
  ].join('\n')

  expect(openQuestions(text)).toEqual(['Stack on #19?'])
  expect(parsePlan('p', text).tasks.map(task => task.id)).toEqual(['T1'])
})

test('a bold lead is the question, followed by its owner and background', () => {
  expect(splitQuestion('**Load on create or on mount?** (user) The plan loads on `create`.')).toEqual({
    question: 'Load on create or on mount?',
    owner: 'user',
    context: 'The plan loads on `create`.',
  })
  expect(splitQuestion('__Which crate?__ Chrono is already used.')).toEqual({ question: 'Which crate?', owner: null, context: 'Chrono is already used.' })
})

test('without a bold lead the question runs through its first question mark', () => {
  expect(splitQuestion('Should offsets accept `Z`? (lead) Parsers differ. Why?')).toEqual({
    question: 'Should offsets accept `Z`?',
    owner: 'lead',
    context: 'Parsers differ. Why?',
  })
  expect(splitQuestion('Is 1?2 fine? Yes.')).toEqual({ question: 'Is 1?2 fine?', owner: null, context: 'Yes.' })
})

test('a bullet with neither is the question whole, and odd bullets do not throw', () => {
  expect(splitQuestion('Pick a flag name')).toEqual({ question: 'Pick a flag name', owner: null, context: '' })
  expect(splitQuestion('')).toEqual({ question: '', owner: null, context: '' })
  expect(splitQuestion('**Only a lead**')).toEqual({ question: 'Only a lead', owner: null, context: '' })
  expect(splitQuestion('** ** (user) background')).toEqual({ question: '** ** (user) background', owner: null, context: '' })
  expect(splitQuestion('** ** Which one? (user) background')).toEqual({ question: '** ** Which one?', owner: 'user', context: 'background' })
  expect(splitQuestion('**Unclosed lead (user)')).toEqual({ question: '**Unclosed lead (user)', owner: null, context: '' })
})

test('separators between the owner and the background are dropped', () => {
  for (const rest of ['(user). Does it?', '(user): Does it?', '(user) — Does it?', '(user) - Does it?', '(user), ; – Does it?']) {
    expect(splitQuestion(`**Which?** ${rest}`)).toEqual({ question: 'Which?', owner: 'user', context: 'Does it?' })
  }
})
