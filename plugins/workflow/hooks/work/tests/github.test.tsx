import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { ciFromChecks, readGitHub } from '../github'
import { parseOrigin } from '../origin'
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

  const heads = calls.filter(call => call.startsWith('gh pr list')).map(call => /^gh pr list --repo github\.com\/acme\/app --author @me --state all --head (\S+) --limit 20 --json /.exec(call)?.[1])

  expect(new Set(heads)).toEqual(new Set([BRANCH, 'main']))
  expect((await ui.find({ type: 'Text', text: /^#12 / }))?.text).toBe('#12 open')
  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe('CI ✗')
  expect((await ui.find({ type: 'Text', text: /comment/ }))?.text).toBe('3 comments')
  expect((await ui.find({ type: 'Text', text: /GitHub/ }))?.text).toBe('GitHub · read now')
  await ui.unmount()
})

const ORIGIN = parseOrigin('git@github.com:acme/app.git')!
const BASE = 'feat/base'
const BASE_PULL = { ...PULL_REQUESTS[0], number: 7, branch: BASE }

function ghOf(failing: string[] = []) {
  const asked: string[] = []
  const run = async (argv: string[]) => {
    const head = argv[argv.indexOf('--head') + 1] ?? ''
    const listed = [...PULL_REQUESTS, BASE_PULL].filter(pull => pull.branch === head)

    asked.push(head)

    return failing.includes(head) ? { exitCode: 1, stdout: '', stderr: 'HTTP 504' } : { exitCode: 0, stdout: JSON.stringify(listed), stderr: '' }
  }

  return { asked, $: { process: { run } } as unknown as EngineInterface }
}

test('each distinct branch is asked for with --head, once, and no branch makes no call', async () => {
  const { asked, $ } = ghOf()
  const read = await readGitHub($, ORIGIN, [BRANCH, BASE, BRANCH])

  expect(asked.sort()).toEqual([BASE, BRANCH].sort())
  expect(read.map(found => found.pullRequest.number).sort()).toEqual([12, 7, 9])
  expect(await readGitHub($, ORIGIN, [])).toEqual([])
  expect(asked).toHaveLength(2)
})

test('a failed read of one branch fails the whole read', async () => {
  const { $ } = ghOf([BASE])

  await expect(readGitHub($, ORIGIN, [BRANCH, BASE])).rejects.toThrow('504')
})
