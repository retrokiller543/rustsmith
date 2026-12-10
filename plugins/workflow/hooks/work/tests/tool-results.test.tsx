import { expect, test } from 'claude-code/testing'

import { fakeHost, ROOT, startSession, TREE } from './fixtures'
import { openInbox, titles } from './inbox-kit'

// The engine accepts only a string, an array or nothing as the `result` of a plugin's tool. The test
// engine does not check that, so these assert it directly.
const HOST = {
  commands: {
    'gh auth status': { exitCode: 1 },
    'tea logins list': { stdout: '[]' },
    'git rev-parse --path-format=absolute --git-common-dir': { stdout: `${ROOT}/.git\n` },
    'git diff HEAD --binary': { stdout: 'diff' },
    'git ls-files --others': { stdout: '' },
    'git rev-parse --show-toplevel': { stdout: `${TREE}\n` },
  },
  commandsIn: { '/elsewhere': { 'git rev-parse --show-toplevel': { exitCode: 128 } } },
  heads: { [TREE]: 'abc' },
  files: { [`${ROOT}/.git/info/exclude`]: '' },
}

test('ask_user and close_question answer with text, and the question reaches the tab', async ($, on) => {
  fakeHost(on, HOST)
  await startSession($)

  const asked = await $.tool.call({ tool: 'mcp__workflow__ask_user', question: 'Which flag?' })

  expect(asked.result).toBe('Asked as Q1; the person was notified. Carry on with what does not depend on it.')

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Q1 Which flag?'])
  await ui.unmount()

  expect((await $.tool.call({ tool: 'mcp__workflow__close_question', id: 'Q1' })).result).toBe('Q1 closed.')
  expect((await $.tool.call({ tool: 'mcp__workflow__close_question', id: 'Q1' })).result).toBe('Q1 was not open.')
})

test('report_findings answers with the work order as text', async ($, on) => {
  fakeHost(on, HOST)
  await startSession($)

  const reported = await $.tool.call({
    tool: 'mcp__workflow__report_findings',
    worktree: TREE,
    findings: [{ id: 'GENERAL-2', status: 'pass', text: 'errors are handled' }],
  })

  expect(reported.isError).toBeUndefined()
  expect(typeof reported.result).toBe('string')
})

test('a failed report_findings says why', async ($, on) => {
  fakeHost(on, HOST)
  await startSession($)

  const reported = await $.tool.call({ tool: 'mcp__workflow__report_findings', worktree: '/elsewhere', findings: [] })

  expect(reported.text).toMatch(/^report_findings failed: .*not inside a git worktree/)
})
