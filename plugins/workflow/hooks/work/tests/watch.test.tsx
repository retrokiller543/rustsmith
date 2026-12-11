import { expect, test } from 'claude-code/testing'

import { OWN_POST_MARKER } from '../watch/model'
import type { Reply } from './fixtures'
import { BRANCH, fakeHost, LEDGER, REQUEST, TREE } from './fixtures'
import { openSidebar, startSession } from './session-kit'

const REQUEST_FILE = JSON.stringify({ number: 12, branch: BRANCH, worktree: TREE, handledThrough: 0, pending: [] })
const GITHUB: Record<string, Reply> = {
  'git remote get-url origin': { stdout: 'git@github.com:team/app.git\n' },
  'gh pr list': { stdout: '[]' },
  'gh pr view 12': { stdout: JSON.stringify({ state: 'OPEN', isDraft: false, commit: 'c1', checks: ['SUCCESS'] }) },
  'gh api --hostname github.com --paginate --slurp repos/team/app/issues/12/comments': {
    stdout: JSON.stringify([[{ id: 1, body: 'looks good', user: { login: 'ana' }, html_url: 'u1' }]]),
  },
  'gh api --hostname github.com --paginate --slurp repos/team/app/pulls/12/comments': { stdout: '[[]]' },
  'gh api --hostname github.com --paginate --slurp repos/team/app/pulls/12/reviews': {
    stdout: JSON.stringify([[{ id: 5, body: '', state: 'COMMENTED', user: { login: 'bo' } }]]),
  },
}
const FORGEJO: Record<string, Reply> = {
  'git remote get-url origin': { stdout: 'https://git.example.org/team/app.git\n' },
  'gh auth status': { exitCode: 1 },
  'tea logins list': { stdout: JSON.stringify([{ name: 'Home', url: 'https://git.example.org', user: 'me' }]) },
  'tea api --login Home repos/team/app/pulls?': { stdout: '[]' },
  'tea api --login Home repos/team/app/pulls/12/reviews/40/comments': {
    stdout: JSON.stringify([{ id: 41, body: 'rename this', user: { login: 'bo' } }]),
  },
  'tea api --login Home repos/team/app/pulls/12/reviews?': {
    stdout: JSON.stringify([{ id: 40, body: '', state: 'REQUEST_CHANGES', comments_count: 1, user: { login: 'bo' } }]),
  },
  'tea api --login Home repos/team/app/pulls/12': {
    stdout: JSON.stringify({ number: 12, state: 'open', head: { ref: BRANCH, sha: 'c2' } }),
  },
  'tea api --login Home repos/team/app/issues/12/comments?': {
    stdout: JSON.stringify([
      { id: 30, body: 'old', user: { login: 'ana' } },
      { id: 31, body: `Done.\n${OWN_POST_MARKER}`, user: { login: 'me' } },
    ]),
  },
  'tea api --login Home repos/team/app/commits/c2/status': { stdout: JSON.stringify({ state: 'failure', total_count: 1 }) },
}
const SEEN_LEDGER = JSON.stringify({
  seq: 0,
  wokeThrough: 0,
  pulls: [{ number: 12, seen: ['comment:30'], state: 'open', ci: 'running', commit: 'c1', checkedAt: 0 }],
  events: [],
})

test('the first read of a GitHub pull request is a quiet baseline', async ($, on) => {
  const trace = fakeHost(on, { commands: GITHUB, files: { [REQUEST]: REQUEST_FILE } })

  await startSession($)

  const ui = await openSidebar($)
  const ledger = JSON.parse(trace.files.get(LEDGER) ?? '{}')

  expect(trace.toasts).toEqual(['Watching PR #12'])
  expect(trace.prompts).toEqual([])
  expect(ledger.pulls[0].seen).toEqual(['comment:1'])
  expect(ledger.pulls[0].ci).toBe('passed')
  expect((await ui.find({ type: 'Text', text: /^Watching/ }))?.text).toBe('Watching #12')
  await ui.unmount()
})

test('new Forgejo review activity and a red pipeline wake the session once', async ($, on) => {
  const trace = fakeHost(on, { commands: FORGEJO, files: { [REQUEST]: REQUEST_FILE, [LEDGER]: SEEN_LEDGER } })

  await startSession($)

  const ui = await openSidebar($)
  const ledger = JSON.parse(trace.files.get(LEDGER) ?? '{}')

  expect(ledger.pulls[0].seen).toEqual(['comment:30', 'review:40', 'inline:41'])
  expect(ledger.events.map((event: { kind: string }) => event.kind)).toEqual(['activity', 'ci'])
  expect(ledger.wokeThrough).toBe(2)
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('PR #12')
  expect(trace.prompts[0]).toContain('CI failed on c2')
  expect((await ui.find({ type: 'Text', text: /new/ }))?.text).toBe('  CI failed · 2 new')
  await ui.unmount()
})

test('removing the watch request stops the watcher and drops its ledger', async ($, on) => {
  const trace = fakeHost(on, { commands: GITHUB, files: { [REQUEST]: REQUEST_FILE } })

  await startSession($)
  await (await openSidebar($)).unmount()
  trace.files.delete(REQUEST)

  const ui = await openSidebar($)

  expect(trace.files.has(LEDGER)).toBe(false)
  expect(await ui.find({ type: 'Text', text: /^Watching/ })).toBeUndefined()
  await ui.unmount()
})
