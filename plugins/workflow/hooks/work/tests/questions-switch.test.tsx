import { expect, test } from 'claude-code/testing'

import { fakeHost, runWork, startSession, TREE } from './fixtures'
import { ask, openInbox, titles } from './inbox-kit'
import { FALLBACK, FILE, HOST } from './questions-kit'

test('/work questions off keeps a new question in memory only, and on writes it again', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  expect(await runWork($, 'questions')).toContain('(on)')
  expect(await runWork($, 'questions off')).toContain('(off)')

  const asked = await ask($, 'Ship it?', { worktree: TREE })

  expect(asked.result).toContain('not saved')
  expect(trace.files.has(FALLBACK)).toBe(false)
  expect(await runWork($, 'questions')).toContain('(off)')

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q1 Ship it?'])
  await ui.unmount()

  expect(await runWork($, 'questions on')).toContain('(on)')
  await ask($, 'Again?', { worktree: TREE })
  expect(trace.files.get(FALLBACK)).toContain('- **Q2** (asked 1970-01-01): Again?')
})

test('questions already in files still show while the switch is off', async ($, on) => {
  fakeHost(on, { ...HOST, files: { [FALLBACK]: FILE } })
  await startSession($)
  await runWork($, 'questions off')

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q4 Does select-all cover only the current page?'])
  await ui.unmount()
})

test('/work questions answers when the repository is not found or the word is unknown', async ($, on) => {
  fakeHost(on, { ...HOST, cwd: '/elsewhere', engineRepo: null })
  await startSession($)

  expect(await runWork($, 'questions on')).toContain('Not in a git repository')
  expect(await runWork($, 'questions maybe')).toContain('Usage: /work questions')
})

test('/work questions says the refresh failed instead of that there is no repository', async ($, on) => {
  const host = { ...HOST, brokenCwd: undefined as string | undefined }

  fakeHost(on, host)
  await startSession($)
  host.brokenCwd = 'cwd gone'

  const said = await runWork($, 'questions')

  expect(said).toContain('refresh failed')
  expect(said).not.toContain('Not in a git repository')
})
