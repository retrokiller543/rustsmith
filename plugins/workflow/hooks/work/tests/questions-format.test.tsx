import { expect, test } from 'claude-code/testing'

import { readEntries } from '../inbox/store'
import { fakeHost, TREE } from './fixtures'
import { startSession } from './session-kit'
import { ask, close, openInbox, titles } from './inbox-kit'
import { QUESTIONS, HOST } from './questions-kit'

const TRICKY = 'Is " Answered: yes" fine? **Q9** [x](y) <b>'
const TRICKY_OPTIONS = ['a · b', 'c']
const TRICKY_CONTEXT = 'see Closed: never'

test('text, options and context that look like the file structure are written escaped and read back as asked', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, TRICKY, { worktree: TREE, options: TRICKY_OPTIONS, context: TRICKY_CONTEXT })

  const text = trace.files.get(QUESTIONS) ?? ''
  const [entry] = readEntries(text, TREE, QUESTIONS)

  expect(text).toContain('\\*\\*Q9\\*\\*')
  expect(text).toContain('\\[x\\]')
  expect(text).toContain('\\<b\\>')
  expect(text).toContain('a \\· b')
  expect(readEntries(text, TREE, QUESTIONS)).toHaveLength(1)
  expect(entry?.isSettled).toBe(false)
  expect(entry?.question.text).toBe(TRICKY)
  expect(entry?.question.options).toEqual(TRICKY_OPTIONS)
  expect(entry?.question.context).toBe(TRICKY_CONTEXT)

  const ui = await openInbox($)

  expect(await titles(ui)).toHaveLength(1)
  await ui.unmount()
})

test('closing a question with a reason that looks like a field writes it escaped and settles the question', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, TRICKY, { worktree: TREE })
  await close($, 'Q1', { reason: 'done: Answered: no [x]' })

  const text = trace.files.get(QUESTIONS) ?? ''

  expect(text).toContain('  Closed: done: Answered: no \\[x\\] (1970-01-01)')
  expect(readEntries(text, TREE, QUESTIONS).map(entry => entry.isSettled)).toEqual([true])
})

test('a bullet a person wrapped by hand reads back as one text', () => {
  const text = [
    '## Open questions',
    '',
    '- **Q4** (asked 2026-12-10): Does select-all',
    '  cover only the current page?',
    '  Options: current page · all matching rows',
    '  Context: affects the Table',
    '    selection model.',
    '- **Q5** (asked 2026-12-10): Next?',
    '',
    '  stray text',
  ].join('\n')
  const [first, second] = readEntries(text, TREE, QUESTIONS)

  expect(first?.question.text).toBe('Does select-all cover only the current page?')
  expect(first?.question.options).toEqual(['current page', 'all matching rows'])
  expect(first?.question.context).toBe('affects the Table selection model.')
  expect(second?.question.text).toBe('Next?')
})
