import { expect, test } from 'claude-code/testing'

import { ciFromChecks, readGitHub } from '../github'
import { parseOrigin } from '../origin'
import { BRANCH, fakeHost } from './fixtures'
import { stub } from './git-kit'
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

const ORIGIN = parseOrigin('git@github.com:acme/app.git')!
const BASE = 'feat/base'
const BASE_PULL = { ...PULL_REQUESTS[0], number: 7, branch: BASE }
const OTHERS = Array.from({ length: 100 }, (_, at) => ({ ...PULL_REQUESTS[2], number: 100 + at, branch: `${BRANCH}-${at}` }))
const ALL = [...PULL_REQUESTS, BASE_PULL, OTHERS[0]]
const LIST_BASE = 'gh pr list --repo github.com/acme/app --author @me --state all --head '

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

test('each distinct branch is asked for with --head, once, and no branch makes no call', async () => {
  const { $, calls } = stub({ 'gh pr list': { stdout: JSON.stringify(ALL) } })
  const read = await readGitHub($, ORIGIN, [BRANCH, BASE, BRANCH])

  expect(calls.map(call => /--head (\S+) /.exec(call)?.[1]).sort()).toEqual([BASE, BRANCH].sort())
  expect(read.map(found => found.pullRequest.number).sort()).toEqual([12, 7, 9])
  expect(await readGitHub($, ORIGIN, [])).toEqual([])
  expect(calls).toHaveLength(2)
})

test('pull requests of other branches whose names begin with the asked one are left out', async () => {
  const { $ } = stub({ 'gh pr list': { stdout: JSON.stringify(ALL) } })
  const read = await readGitHub($, ORIGIN, [BRANCH])

  expect(read.map(found => found.branch)).toEqual([BRANCH, BRANCH])
})

test('a failed read of one branch fails the whole read', async () => {
  const { $ } = stub({ 'gh pr list': { stdout: JSON.stringify(ALL) }, [`${LIST_BASE}${BASE} `]: { exitCode: 1, stderr: 'HTTP 504' } })

  await expect(readGitHub($, ORIGIN, [BRANCH, BASE])).rejects.toThrow('504')
})

test('a full list without a pull request of the branch is read again with a wider limit, which finds it', async () => {
  const { $, calls } = stub({ 'gh pr list': { stdout: JSON.stringify([...OTHERS.slice(0, 50), ...PULL_REQUESTS.slice(0, 1)]) } })
  const read = await readGitHub($, ORIGIN, [BRANCH])

  expect(read.map(found => found.pullRequest.number)).toEqual([12])
  expect(calls.map(call => /--limit (\d+) /.exec(call)?.[1])).toEqual(['20', '100'])
})

test('two full lists without a pull request of the branch reject, naming the branch', async () => {
  const { $ } = stub({ 'gh pr list': { stdout: JSON.stringify([...OTHERS, ...PULL_REQUESTS.slice(0, 1)]) } })

  await expect(readGitHub($, ORIGIN, [BRANCH])).rejects.toThrow(`the pull request of ${BRANCH} could not be told apart`)
})

test('a read of one branch stopped at its timeout fails the whole read instead of answering none', async () => {
  const { $ } = stub({ 'gh pr list': { stdout: JSON.stringify(ALL) } })
  const run = $.process.run.bind($.process)
  const stopped = { process: { run: async (argv: readonly string[], init?: object) => (argv.includes(BASE) ? Promise.reject(new Error('timed out after 20000ms')) : run(argv, init)) } } as unknown as typeof $

  await expect(readGitHub(stopped, ORIGIN, [BRANCH, BASE])).rejects.toThrow('timed out')
})
