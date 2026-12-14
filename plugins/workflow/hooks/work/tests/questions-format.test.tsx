import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { collectInbox } from '../inbox/collect'
import { loadDrafts } from '../inbox/answers'
import { readOptions } from '../inbox/options'
import { formatQuestion, loadQuestions, readEntries } from '../inbox/store'

import { BRANCH, fakeHost, ROOT, TREE } from './fixtures'
import { checkoutAtPath } from './scope-kit'
import { startSession } from './session-kit'
import { slug } from '../view/inbox'
import { ask, askedTab, close, markdown, openInbox, pick, shownText, titles, write } from './inbox-kit'
import { askedInFile, multiPicked, QUESTIONS, HOST, questionWith } from './questions-kit'

const WORK = { repo: ROOT, id: 'plan:2026-12-12-export' }
const WORK_LINE = `  Work: plan:2026-12-12-export · ${ROOT}`
const UNREAD: [string, string][] = [
  ['no repository', '  Work: plan:a'],
  ['no id', `  Work:  · ${ROOT}`],
  ['a third part', `  Work: plan:a · ${ROOT} · more`],
  ['an id that names no plan or act', `  Work: task:a · ${ROOT}`],
  ['an id with a space', `  Work: plan:a b · ${ROOT}`],
  ['a repository that is no absolute path', '  Work: plan:a · app'],
  ['nothing', '  Work:'],
]
const TRICKY = 'Is " Answered: yes" fine? **Q9** [x](y) <b>'
const TRICKY_OPTIONS = ['a · b', 'c']
const TRICKY_CONTEXT = 'see Closed: never'

test('text, options and context that look like the file structure are written escaped and read back as asked', async ($, on) => {
  const { text, entries } = await askedInFile($, on, [[TRICKY, { options: TRICKY_OPTIONS, context: TRICKY_CONTEXT }]])
  const [entry] = entries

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
  const { text, entries } = await askedInFile($, on, [
    [
      'Which shape?',
      {
        context: MARKDOWN_CONTEXT,
        answer: 'multi',
        options: [{ label: 'Wide', detail: '| x |\n|---|\n- a\n  - b', recommended: true }, 'Narrow', { label: 'Tall', recommended: true }, { label: 'Flat', detail: '```\nx\n```' }],
      },
    ],
  ])
  const [entry] = entries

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
  const { text, entries } = await askedInFile($, on, [
    ['First?', { options: [{ label: 'a', detail: 'x' }, 'b', 'c'] }],
    ['Second?', { options: ['a', 'b'] }],
  ])
  const [first, second] = entries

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
  const { entries } = await askedInFile($, on, [
    ['Ship it?', { answer: 'confirm' }],
    ['Why?', {}],
  ])
  const [ship, why] = entries

  expect(ship?.question.options.map(option => option.label)).toEqual(['Yes', 'No'])
  expect(ship?.question.answer).toBe('confirm')
  expect(why?.question.answer).toBe('text')
  expect(readEntries('## Open questions\n\n- **Q1** (asked 2026-12-10): Old?\n  Options: a · b\n', TREE, QUESTIONS)[0]?.question.options).toEqual([
    { label: 'a', detail: '', isRecommended: false },
    { label: 'b', detail: '', isRecommended: false },
  ])
})

test('pressing options of a multiple choice toggles them, and the answer joins the labels with a comma', async ($, on) => {
  const { trace, ui } = await multiPicked($, on, ['--tz', '--zone', '--utc'], [0, 1, 2, 1])

  await ui.press({ key: 'send' })
  expect(trace.prompts.flat().join('\n')).toContain('- Q1 ("Which flags?"): --tz, --utc')
  await ui.unmount()
})

for (const breakChar of ['\r', '\u2028', '\u2029', '\n']) {
  test(`a line break ${JSON.stringify(breakChar)} in a context or a detail keeps every field of the question`, () => {
    const options = readOptions([{ label: 'a', detail: `one${breakChar}two`, recommended: true }, 'b'])
    const question = questionWith(options, { context: `one${breakChar}two`, worktree: TREE })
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

test('two labels cut to the same start, and a literal label equal to a cut one, stay distinct and are read the same again', () => {
  const start = 'y'.repeat(70)
  const cut = `${'y'.repeat(59)}…`
  const options = readOptions([cut, `${start}1`, `${start}2`])

  expect(new Set(options.map(option => option.label)).size).toBe(3)
  expect(options.every(option => [...option.label].length <= 60)).toBe(true)
  expect(options[0]?.label).toBe(cut)
  expect(readOptions(options)).toEqual(options)
})

test('a label is cut by characters, so a character outside the basic plane is never split', () => {
  const [option] = readOptions([`${'x'.repeat(58)}${'😀'.repeat(5)}`])

  expect(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(option?.label ?? '')).toBe(false)
  expect([...(option?.label ?? '')]).toHaveLength(60)
  expect(option?.label.endsWith('😀…')).toBe(true)
})

test('the tab over a question stored by the previous version, with string options and no answer kind, draws it and its options', async ($, on) => {
  fakeHost(on, HOST)
  on('state.get', { key: 'questions' }, () => ({ value: { value: { next: 2, open: [{ id: 'Q1', text: 'Old one?', context: '', worktree: ROOT, options: ['--tz', '--zone'], askedAt: 0 }] } as never, version: 1 } }))

  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q1 Old one?'])
  await pick(ui, `q:${ROOT}:Q1`, 1)
  expect(await shownText(ui)).toContain('→ --zone')
  await ui.unmount()
})

test('Undo clears the picks of a multiple choice', async ($, on) => {
  const { ui } = await multiPicked($, on, ['--tz', '--zone'], [0, 1])

  expect(await shownText(ui)).toContain('→ --tz, --zone')
  await ui.press({ key: `undo-${slug(`q:${ROOT}:Q1`)}` })
  expect(await shownText(ui)).not.toContain('→')
  await ui.unmount()
})

test('a multiple choice answered with a note sends the labels joined with a comma, a dash and the note', async ($, on) => {
  const { trace, ui } = await multiPicked($, on, ['a', 'b', 'c'], [0, 1])

  await write(ui, `q:${ROOT}:Q1`, 'note')
  await ui.press({ key: 'send' })
  expect(trace.prompts.flat().join('\n')).toContain('- Q1 ("Which flags?"): a, b — note')
  await ui.unmount()
})

test('stored drafts keep valid picks and drop malformed ones', () => {
  expect(
    loadDrafts([
      { key: 'k1', choice: null, note: '', picks: ['a', 7, '', 'b', null] },
      { key: 'k2', picks: 'a' },
      { key: 'k3', picks: [1, ''], note: 'x' },
    ]),
  ).toEqual([
    { key: 'k1', choice: null, note: '', picks: ['a', 'b'] },
    { key: 'k3', choice: null, note: 'x' },
  ])
})

test('the open card names the recommended option and draws the detail of each, so a label cut to fit is read in full', async ($, on) => {
  const long = `${'w'.repeat(70)}`
  const options = [{ label: 'Wide', detail: 'line one\nline two', recommended: true }, long, 'Plain']
  const { ui } = await askedTab($, on, [['Which?', { context: 'Pick one.', options }]], { host: HOST })
  const drawn = await markdown(ui)

  expect(drawn).toEqual(['Pick one.', 'line one\nline two', long])
  expect(await shownText(ui)).toContain('Recommended: Wide')
  await ui.unmount()
})

test('a question without option details or a recommendation shows its context and nothing more', async ($, on) => {
  const { ui } = await askedTab($, on, [['Which?', { context: 'Pick one.', options: ['a', 'b'] }]], { host: HOST })

  expect(await markdown(ui)).toEqual(['Pick one.'])
  expect(await shownText(ui)).not.toContain('Recommended')
  await ui.unmount()
})

test('a card keeps the context and the options of its question as they are stored', () => {
  const options = readOptions([{ label: 'Wide', detail: 'line one\nline two', recommended: true }, 'Plain'])
  const [item] = collectInbox({ next: 2, open: [questionWith(options)] })

  expect(item).toMatchObject({ title: 'Q1 Which?', body: 'Pick one.', options, place: null, isExact: false })
})


/** A questions file with one open question and this `Work:` line under it. */
function fileWith(line: string): string {
  return ['## Open questions', '', '- **Q1** (asked 2026-12-10): Which?', line, ''].join('\n')
}

test('the work of a question is written under it and read back with the question, escapes and all', () => {
  const tricky = { repo: '/work/app', id: 'act:feat/a·b[x]' }
  const text = `## Open questions\n\n${formatQuestion(questionWith([], { work: tricky }))}\n`
  const [entry] = readEntries(text, TREE, QUESTIONS)

  expect(formatQuestion(questionWith([], { work: WORK }))).toContain(WORK_LINE)
  expect(text).toContain('Work: act:feat/a\\·b\\[x\\] · /work/app')
  expect(entry?.question.work).toEqual(tricky)
  expect(entry?.isWorkUnread).toBe(false)
})

test('the work of a question is the last line of its bullet, after its options, recommendation, answer kind and context, and the bullet reads back as the same question', () => {
  const options = [{ label: 'Wide', detail: 'all of it', isRecommended: true }, { label: 'Narrow', detail: '', isRecommended: false }]
  const question = questionWith(options, { work: WORK, answer: 'multi', context: 'Pick the shape.' })
  const bullet = formatQuestion(question)
  const lines = bullet.split('\n').map(line => line.trim().split(':')[0])
  const [entry] = readEntries(`## Open questions\n\n${bullet}\n`, TREE, QUESTIONS)

  expect(lines.slice(1)).toEqual(['Options', 'Details', 'Recommended', 'Answer', 'Context', 'Work'])
  expect(entry?.question).toMatchObject({ id: 'Q1', text: 'Which?', options, answer: 'multi', context: 'Pick the shape.', work: WORK })
})

test('a question without work writes no line and reads back without the field', () => {
  const text = `## Open questions\n\n${formatQuestion(questionWith([], { work: null }))}\n`
  const [entry] = readEntries(text, TREE, QUESTIONS)

  expect(text).not.toContain('Work:')
  expect(entry?.question).not.toHaveProperty('work')
  expect(entry?.isWorkUnread).toBe(false)
})

for (const [what, line] of UNREAD) {
  test(`a Work line with ${what} names no work, and says so`, () => {
    const [entry] = readEntries(fileWith(line), TREE, QUESTIONS)

    expect(entry?.question).not.toHaveProperty('work')
    expect(entry?.isWorkUnread).toBe(true)
  })
}

test('a Work line is read whichever repository it names, and a file without one reads as before', () => {
  const [named] = readEntries(fileWith('  Work: plan:a · /work/other'), TREE, QUESTIONS)
  const [plain] = readEntries(fileWith('  Options: yes · no'), TREE, QUESTIONS)

  expect(named?.question.work).toEqual({ repo: '/work/other', id: 'plan:a' })
  expect(plain?.question).not.toHaveProperty('work')
  expect(plain?.isWorkUnread).toBe(false)
})

test('a question reads back with its work from its file, that of another repository too, and only a Work line that names none is told', async () => {
  const text = `${fileWith(WORK_LINE)}- **Q2** (asked 2026-12-10): Other?\n  Work: plan:a · /work/other\n- **Q3** (asked 2026-12-10): Third?\n  Work: plan:a · other\n`
  const files = { exists: async () => true, read: async () => text }
  const { open, failures } = await loadQuestions({ fs: files } as unknown as EngineInterface, [checkoutAtPath(TREE, ROOT, BRANCH)])

  expect(open.map(question => [question.id, question.work])).toEqual([['Q1', WORK], ['Q2', { repo: '/work/other', id: 'plan:a' }], ['Q3', undefined]])
  expect(failures).toEqual([expect.stringContaining('Q3 has a Work: line that names no work')])
})
