import { expect, test } from 'claude-code/testing'

import { questionKey } from '../inbox/collect'
import { fakeHost, TREE } from './fixtures'
import { stateHolds } from './inbox-cards-kit'
import { startSession } from './session-kit'
import { ask, close, openInbox, pick, shownText, titles } from './inbox-kit'
import { QUESTIONS, FILE, HOST, renumbered } from './questions-kit'

const UNREADABLE = 'no implementation for fs.read'

test('a write that fails keeps the question in memory and says it is not saved', async ($, on) => {
  fakeHost(on, { ...HOST, unwritable: [`${TREE}/.tasks`] })
  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(asked.result).toContain('not saved')

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q1 Ship it?'])
  await ui.unmount()
})

test('an item whose file cannot be written says why, and that it is lost if the session restarts', async ($, on) => {
  fakeHost(on, { ...HOST, unwritable: [`${TREE}/.tasks`] })
  await startSession($)
  await ask($, 'Ship it?', { worktree: TREE })

  const ui = await openInbox($)
  const shown = await shownText(ui)

  expect(shown).toContain('not saved: ')
  expect(shown).toContain('lost if the session restarts')
  await ui.unmount()
})

test('a question held in memory only is written to its file on a later refresh', async ($, on) => {
  const unwritable = [`${TREE}/.tasks`]
  const trace = fakeHost(on, { ...HOST, unwritable })

  await startSession($)

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(asked.result).toContain('not saved')
  expect(trace.files.has(QUESTIONS)).toBe(false)

  unwritable.length = 0
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.get(QUESTIONS)).toContain('- **Q1** (asked 1970-01-01): Ship it?')
})

test('a question written by a refresh keeps its file when the file cannot be read back', async ($, on) => {
  const unwritable = [`${TREE}/.tasks`]
  const unreadable: string[] = []
  const trace = fakeHost(on, { ...HOST, unwritable, unreadable })

  await startSession($)
  await ask($, 'Ship it?', { worktree: TREE })
  unwritable.length = 0
  unreadable.push(`${TREE}/.tasks`)
  await openInbox($).then(ui => ui.unmount())

  const ui = await openInbox($)

  expect(await shownText(ui)).not.toContain('not saved')
  expect(trace.files.get(QUESTIONS)?.match(/\*\*Q1\*\*/g)).toHaveLength(1)
  await ui.unmount()
})

test('a question whose number was taken meanwhile gets a new one, and the person and the agent are told', async ($, on) => {
  const trace = await renumbered($, on)
  const notice = `Q1 in ${TREE} is now Q6`

  expect(trace.toasts).toContain(notice)
  expect(trace.files.get(QUESTIONS)).toContain('- **Q6** (asked 1970-01-01): Ship it?')

  const next = await ask($, 'Another?', { worktree: TREE })
  const after = await ask($, 'Once more?', { worktree: TREE })

  expect(JSON.stringify(next)).toContain(notice)
  expect(JSON.stringify(after)).not.toContain(notice)
})

test('the questions this session asked are kept in its state, and follow a new number', async ($, on) => {
  const asked = stateHolds(on, 'asked', [])

  await renumbered($, on)
  expect(asked.kept).toEqual([`${TREE}\nQ6`])
  await ask($, 'Another?', { worktree: TREE })
  expect(asked.kept).toEqual([`${TREE}\nQ6`, `${TREE}\nQ7`])
})

test('the notice about a new number also rides on the next close_question reply', async ($, on) => {
  await renumbered($, on)

  expect(JSON.stringify(await close($, 'Q9'))).toContain(`Q1 in ${TREE} is now Q6`)
})

test('closing a renumbered question by its old number is refused, and closing it by the new one settles it', async ($, on) => {
  const trace = await renumbered($, on)
  const refused = await close($, 'Q1', { worktree: TREE })

  expect(JSON.stringify(refused)).toContain('was renumbered to Q6 when it was saved; close Q6.')
  expect(trace.files.get(QUESTIONS)).not.toContain('Closed:')

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q1 Does select-all cover only the current page?', 'Q6 Ship it?'])
  await ui.unmount()

  await close($, 'Q6', { worktree: TREE, reason: 'moot' })
  expect(trace.files.get(QUESTIONS)).toContain('- **Q6** (asked 1970-01-01): Ship it?\n  Closed: moot')

  const again = await close($, 'Q1', { worktree: TREE, reason: 'moot' })

  expect(JSON.stringify(again)).toContain('Q1 closed.')
})

test('a renumbered question another session settled in the file no longer holds its old number back', async ($, on) => {
  const trace = await renumbered($, on)

  trace.files.set(QUESTIONS, `${trace.files.get(QUESTIONS) ?? ''}  Closed: moot (2026-12-11)\n`)
  await openInbox($).then(ui => ui.unmount())

  const closed = await close($, 'Q1', { worktree: TREE, reason: 'moot' })

  expect(JSON.stringify(closed)).not.toContain('renumbered')
})

test('a question asked before a refresh found its worktree says why it is not saved when the refresh fails', async ($, on) => {
  fakeHost(on, { ...HOST, brokenCwd: 'cwd gone' })

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(JSON.stringify(asked)).toMatch(/not saved: .*session\.cwd/)
})

test('a recording that fails denies with its cause', async ($, on) => {
  fakeHost(on, { ...HOST, brokenClock: 'clock offline' })
  await startSession($)

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(JSON.stringify(asked)).toContain('could not record the question: no implementation for clock.now')
})

test('a failed Answered write is reported in one toast and the answer still goes out', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE }, unwritable: [`${TREE}/.tasks`] })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, questionKey({ worktree: TREE, id: 'Q4' }), 0)
  await ui.press({ key: 'send' })
  await ui.unmount()

  expect(trace.toasts).toHaveLength(1)
  expect(trace.toasts[0]).toMatch(/^Q4 answered, but its questions file could not be updated: /)
  expect(trace.prompts).toHaveLength(1)
})

test('a file that cannot be read is not overwritten, and the question says why it is not saved', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE }, unreadable: [`${TREE}/.tasks`] })

  await startSession($)

  const asked = await ask($, 'Ship it?', { worktree: TREE })
  const ui = await openInbox($)

  expect(asked.result).toContain(`not saved: ${UNREADABLE}`)
  expect(await shownText(ui)).toContain(`not saved: ${UNREADABLE}`)
  expect(trace.files.get(QUESTIONS)).toBe(FILE)
  await ui.unmount()
})

test('a file that cannot be read is reported once per distinct message while the others still load', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE }, unreadable: [`${TREE}/.tasks`] })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await openInbox($).then(ui => ui.unmount())

  expect(trace.toasts.filter(toast => toast.startsWith('Questions files could not be loaded'))).toEqual([`Questions files could not be loaded: ${QUESTIONS}: ${UNREADABLE}`])
})

test('a write that misses because another session wrote first is retried on the new text, and takes the next number', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, concurrent: { path: QUESTIONS, text: FILE } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const asked = await ask($, 'Ship it?', { worktree: TREE })
  const text = trace.files.get(QUESTIONS) ?? ''

  expect(asked.result).toMatch(/^Asked as Q6;/)
  expect(text).toContain('- **Q4** (asked 2026-12-10)')
  expect(text).toContain('- **Q6** (asked 1970-01-01): Ship it?')
})

test('a write that rejects after another session wrote first does not overwrite its question', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, concurrent: { path: QUESTIONS, text: FILE, rejects: true } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const asked = await ask($, 'Ship it?', { worktree: TREE })
  const text = trace.files.get(QUESTIONS) ?? ''

  expect(asked.result).not.toContain('not saved')
  expect(text).toContain('- **Q4** (asked 2026-12-10)')
  expect(text).toContain('- **Q6** (asked 1970-01-01): Ship it?')
})

test('a write that fails for real is tried once more at the current version before the question counts as not saved', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [QUESTIONS]: FILE }, flaky: QUESTIONS })

  await startSession($)

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(asked.result).not.toContain('not saved')
  expect(trace.files.get(QUESTIONS)).toContain('- **Q6** (asked 1970-01-01): Ship it?')
})
