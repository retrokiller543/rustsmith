import { expect, test } from 'claude-code/testing'

import { readOptions } from '../inbox/options'
import { formatQuestion, readEntries } from '../inbox/store'
import { fakeHost, ROOT, TREE } from './fixtures'
import { startSession } from './session-kit'
import { ask, close, openInbox, pick, titles } from './inbox-kit'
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
  expect(entry?.question.options.map(option => option.label)).toEqual(TRICKY_OPTIONS)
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
  expect(first?.question.options).toEqual([
    { label: 'current page', detail: '', isRecommended: false },
    { label: 'all matching rows', detail: '', isRecommended: false },
  ])
  expect(first?.question.answer).toBe('choice')
  expect(first?.question.context).toBe('affects the Table selection model.')
  expect(second?.question.text).toBe('Next?')
})

const MARKDOWN_CONTEXT = [
  'Pick the shape.',
  '',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 \\ |',
  '',
  '- one',
  '  - nested `code`',
  '    - deeper  with  two spaces',
  '',
  '```ts',
  'const x = "a · b"; // \\n stays text',
  '```',
].join('\n')

test('a table, a nested list and a fenced block read back from the file character for character', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Which shape?', {
    worktree: TREE,
    context: MARKDOWN_CONTEXT,
    answer: 'multi',
    options: [{ label: 'Wide', detail: '| x |\n|---|\n- a\n  - b', recommended: true }, 'Narrow', { label: 'Tall', recommended: true }, { label: 'Flat', detail: '```\nx\n```' }],
  })

  const text = trace.files.get(QUESTIONS) ?? ''
  const [entry] = readEntries(text, TREE, QUESTIONS)

  expect(text.split('\n').filter(line => line.startsWith('  Context:'))).toHaveLength(1)
  expect(entry?.question.context).toBe(MARKDOWN_CONTEXT)
  expect(entry?.question.answer).toBe('multi')
  expect(entry?.question.options).toEqual([
    { label: 'Wide', detail: '| x |\n|---|\n- a\n  - b', isRecommended: true },
    { label: 'Narrow', detail: '', isRecommended: false },
    { label: 'Tall', detail: '', isRecommended: false },
    { label: 'Flat', detail: '```\nx\n```', isRecommended: false },
  ])
})

test('an empty detail at the end and in the middle is kept, and a question without details writes none', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'First?', { worktree: TREE, options: [{ label: 'a', detail: 'x' }, 'b', 'c'] })
  await ask($, 'Second?', { worktree: TREE, options: ['a', 'b'] })

  const text = trace.files.get(QUESTIONS) ?? ''
  const [first, second] = readEntries(text, TREE, QUESTIONS)

  expect(first?.question.options.map(option => option.detail)).toEqual(['x', '', ''])
  expect(second?.question.options.map(option => option.detail)).toEqual(['', ''])
  expect(text.match(/Details:/g)).toHaveLength(1)
  expect(text).not.toContain('Recommended:')
  expect(text).not.toContain('Answer:')
})

test('options are read as strings and objects: four kept, one recommendation, a long label cut', () => {
  const long = 'x'.repeat(70)
  const options = readOptions(['a', { label: long, detail: 'more', recommended: true }, { label: 'c', recommended: true }, 'd', 'e'])

  expect(options.map(option => option.label)).toEqual(['a', `${'x'.repeat(59)}…`, 'c', 'd'])
  expect(options.map(option => option.isRecommended)).toEqual([false, true, false, false])
  expect(options[1]?.detail).toBe(`${long}\n\nmore`)
})

test('a file from before details has options without detail or recommendation, and yes or no gets its options', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: TREE, answer: 'confirm' })
  await ask($, 'Why?', { worktree: TREE })

  const text = trace.files.get(QUESTIONS) ?? ''
  const [ship, why] = readEntries(text, TREE, QUESTIONS)

  expect(ship?.question.options.map(option => option.label)).toEqual(['Yes', 'No'])
  expect(ship?.question.answer).toBe('confirm')
  expect(why?.question.answer).toBe('text')
  expect(readEntries('## Open questions\n\n- **Q1** (asked 2026-12-10): Old?\n  Options: a · b\n', TREE, QUESTIONS)[0]?.question.options).toEqual([
    { label: 'a', detail: '', isRecommended: false },
    { label: 'b', detail: '', isRecommended: false },
  ])
})

test('pressing options of a multiple choice toggles them, and the answer joins the labels with a comma', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await ask($, 'Which flags?', { answer: 'multi', options: ['--tz', '--zone', '--utc'] })

  const ui = await openInbox($)

  await pick(ui, `q:${ROOT}:Q1`, 0)
  await pick(ui, `q:${ROOT}:Q1`, 1)
  await pick(ui, `q:${ROOT}:Q1`, 2)
  await pick(ui, `q:${ROOT}:Q1`, 1)
  await ui.press({ key: 'send' })
  expect(trace.prompts.flat().join('\n')).toContain('- Q1 ("Which flags?"): --tz, --utc')
  await ui.unmount()
})

for (const breakChar of ['\r', '\u2028', '\u2029', '\n']) {
  test(`a line break ${JSON.stringify(breakChar)} in a context or a detail keeps every field of the question`, () => {
    const options = readOptions([{ label: 'a', detail: `one${breakChar}two`, recommended: true }, 'b'])
    const question = { id: 'Q1', text: 'Which?', context: `one${breakChar}two`, worktree: TREE, options, answer: 'choice' as const, askedAt: 0 }
    const file = ['## Open questions', '', formatQuestion(question), ''].join('\n')
    const [entry] = readEntries(file, TREE, QUESTIONS)

    expect(entry?.question.text).toBe('Which?')
    expect(entry?.question.context).toBe(`one${breakChar}two`)
    expect(entry?.question.options).toEqual(options)
    expect(entry?.question.options[0]?.isRecommended).toBe(true)
  })
}

test('long labels with the same start stay distinct, and a repeated label is dropped', () => {
  const start = 'y'.repeat(70)
  const options = readOptions([`${start}1`, `${start}2`, 'same', 'same', `${start}1`])
  const labels = options.map(option => option.label)

  expect(new Set(labels).size).toBe(labels.length)
  expect(labels).toHaveLength(3)
  expect(labels.every(label => label.length <= 60)).toBe(true)
  expect(options[0]?.detail).toBe(`${start}1`)
  expect(readOptions(options)).toEqual(options)
})
