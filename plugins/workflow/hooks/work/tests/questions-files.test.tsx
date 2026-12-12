import { expect, test } from 'claude-code/testing'

import { questionKey } from '../inbox/collect'
import { fakeHost, ROOT, TREE } from './fixtures'
import { startSession } from './session-kit'
import { ask, close, openInbox, pick, shownText, titles } from './inbox-kit'
import { ELSEWHERE, FILE, HOST, QUESTIONS } from './questions-kit'

const Q4 = 'Q4 Does select-all cover only the current page?'

test("a question is written in the file's layout, with a multi-line text joined onto one line", async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await ask($, 'Does select-all cover only the current page?\nSecond line', { worktree: TREE, options: ['current page', 'all matching rows'], context: 'affects T3' })
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.get(QUESTIONS)).toBe(
    [
      '# Questions',
      '',
      '## Open questions',
      '',
      '- **Q1** (asked 1970-01-01): Does select-all cover only the current page? Second line',
      '  Options: current page · all matching rows',
      '  Context: affects T3',
      '',
    ].join('\n'),
  )
  expect(trace.files.has(`${QUESTIONS}.tmp`)).toBe(false)
})

test('a worktree writes to the questions file of its branch', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: TREE })

  expect(trace.files.get(QUESTIONS)).toContain('- **Q1** (asked 1970-01-01): Ship it?')
})

test('questions come back from the files after the atom is cleared, with their ids and the tab keys', async ($, on) => {
  fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE } })
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([Q4])
  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  expect(await shownText(ui)).toContain('current page')
  await ui.unmount()

  await close($, 'Q4')

  const next = await ask($, 'Another?', { worktree: TREE })

  expect(next.result).toMatch(/^Asked as Q6;/)
})

test('Send writes Answered under the question and close_question writes Closed; neither deletes it', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE.replace('- **Q5**', '- **Q9** (asked 2026-12-10): Another?\n- **Q5**') } })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })
  await ui.unmount()
  await close($, 'Q9', { reason: 'moot' })

  const text = trace.files.get(QUESTIONS) ?? ''

  expect(text).toContain('  Context: affects the Table selection model in T3.\n  Answered: current page (1970-01-01)\n')
  expect(text).toContain('- **Q9** (asked 2026-12-10): Another?\n  Closed: moot (1970-01-01)\n')
  expect(text).toContain('- **Q5**')
})

test('a question asked before the first refresh does not reuse an id its file already holds', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE.replace('Q4', 'Q1').replace('Q5', 'Q2') } })

  const asked = await ask($, 'Another?', { worktree: TREE })

  expect(asked.result).toMatch(/^Asked as Q3;/)
  expect(trace.files.get(QUESTIONS)).toContain('- **Q3** (asked 1970-01-01): Another?')
})

test('a question asked and closed with a path inside the worktree is settled in the worktree\'s file', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: `${TREE}/src` })

  const closed = await close($, 'Q1', { worktree: `${TREE}/src`, reason: 'moot' })

  expect(JSON.stringify(closed)).toContain('Q1 closed.')
  expect(trace.files.get(QUESTIONS)).toContain('Closed: moot')
})

test('a question another session settled in the file leaves the open list on the next refresh', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await ask($, 'Ship it?', { worktree: TREE })
  trace.files.set(QUESTIONS, `${trace.files.get(QUESTIONS) ?? ''}  Closed: moot (2026-12-11)\n`)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([])
  await ui.unmount()
})

test('the same question number in two worktrees is answered and closed for its own worktree only', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE, [ELSEWHERE]: FILE } })

  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([Q4, Q4])
  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })

  expect(trace.files.get(QUESTIONS)).toContain('Answered: current page')
  expect(trace.files.get(ELSEWHERE)).not.toContain('Answered: current page')
  expect(await titles(ui)).toEqual([Q4])
  await ui.unmount()
})

test('close_question without a worktree names the worktrees when the id is ambiguous, and with one closes just that question', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE, [ELSEWHERE]: FILE } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const ambiguous = await close($, 'Q4')

  expect(JSON.stringify(ambiguous)).toContain(ROOT)
  expect(JSON.stringify(ambiguous)).toContain(TREE)

  await close($, 'Q4', { worktree: ROOT, reason: 'moot' })
  expect(trace.files.get(ELSEWHERE)).toContain('Closed: moot')
  expect(trace.files.get(QUESTIONS)).not.toContain('Closed: moot')
})
