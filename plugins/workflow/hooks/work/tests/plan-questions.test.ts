import { expect, test } from 'claude-code/testing'

import { openQuestions, parsePlan } from '../plan'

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
