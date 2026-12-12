import { expect, test } from 'claude-code/testing'

import { ciFromChecks } from '../github'
import { BRANCH, fakeHost } from './fixtures'
import { openSidebar, startSession } from './session-kit'

const PULL_REQUESTS = [
  {
    number: 12,
    state: 'OPEN',
    isDraft: false,
    url: 'https://github.com/acme/app/pull/12',
    branch: BRANCH,
    commit: 'b2',
    comments: 3,
    checks: ['SUCCESS', 'FAILURE', 'PENDING'],
  },
  {
    number: 9,
    state: 'CLOSED',
    isDraft: false,
    url: 'https://github.com/acme/app/pull/9',
    branch: BRANCH,
    commit: 'a1',
    comments: 0,
    checks: [],
  },
  {
    number: 5,
    state: 'MERGED',
    isDraft: false,
    url: 'https://github.com/acme/app/pull/5',
    branch: 'feat/unrelated',
    commit: 'c3',
    comments: 0,
    checks: ['SUCCESS'],
  },
]

test('check conclusions fold into one CI state, failures first', () => {
  expect(ciFromChecks([])).toBeNull()
  expect(ciFromChecks(['SUCCESS', 'SKIPPED', 'NEUTRAL'])).toBe('passed')
  expect(ciFromChecks(['SUCCESS', 'PENDING'])).toBe('running')
  expect(ciFromChecks(['PENDING', 'TIMED_OUT'])).toBe('failed')
})

test('the open pull request of a worktree branch wins over older closed ones', async ($, on) => {
  const calls: string[] = []

  fakeHost(
    on,
    {
      commands: {
        'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
        'gh pr list': { stdout: JSON.stringify(PULL_REQUESTS) },
      },
    },
    calls,
  )

  await startSession($)

  const ui = await openSidebar($)

  expect(calls.find(call => call.startsWith('gh pr list'))).toMatch(
    /^gh pr list --repo github\.com\/acme\/app --author @me --state all --limit 100 --json /,
  )
  expect((await ui.find({ type: 'Text', text: /^ {2}#/ }))?.text).toBe('  #12 ')
  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe(' CI failed')
  expect((await ui.find({ type: 'Text', text: /comment/ }))?.text).toBe(' · 3 comments')
  expect((await ui.find({ type: 'Text', text: /GitHub/ }))?.text).toBe('GitHub · read now')
  await ui.unmount()
})
