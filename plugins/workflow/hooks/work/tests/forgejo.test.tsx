import { expect, test } from 'claude-code/testing'

import { branchOf, ciFromStatus } from '../forgejo'
import { BRANCH, fakeHost, type Reply, ROOT, type TestOn, TREE } from './fixtures'
import { mountBand, openSidebar, startSession } from './session-kit'

const LOGINS = [
  { name: 'Other', url: 'https://codeberg.org', ssh_host: 'codeberg.org', user: 'me' },
  { name: 'Home', url: 'https://forge.example.org', ssh_host: 'git.example.org', user: 'me' },
]
/** A pull request of mine that is open on the branch of the worktree, listed without a head commit. */
const OPEN = { number: 5, state: 'open', comments: 0, html_url: 'https://git.example.org/team/app/pulls/5', user: { login: 'me' }, head: { ref: BRANCH } }
const CLOSED = [
  {
    number: 8,
    state: 'closed',
    merged: false,
    comments: 0,
    html_url: 'https://git.example.org/team/app/pulls/8',
    user: { login: 'someone-else' },
    head: { ref: BRANCH, sha: 'x9' },
  },
  {
    number: 7,
    state: 'closed',
    merged: true,
    comments: 1,
    html_url: 'https://git.example.org/team/app/pulls/7',
    user: { login: 'me' },
    head: { ref: 'refs/pull/7/head', sha: 'd4' },
  },
]

/** The host of a Forgejo repository whose origin has the login `Home`: `open` and `closed` are the pull requests its forge lists, and `status` answers the call for the CI status of a commit by the end of its line, such as `commits/d4/status`. */
function forgejoHost(on: TestOn, { open = [], closed = [], status = {} }: { open?: object[]; closed?: object[]; status?: Record<string, Reply> }, calls?: string[]) {
  const commands = {
    'git remote get-url origin': { stdout: 'ssh://git@git.example.org/team/app.git\n' },
    'gh auth status': { exitCode: 1 },
    'tea logins list': { stdout: JSON.stringify(LOGINS) },
    'tea api --login Home repos/team/app/pulls?state=open': { stdout: JSON.stringify(open) },
    'tea api --login Home repos/team/app/pulls?state=closed': { stdout: JSON.stringify(closed) },
    ...Object.fromEntries(Object.entries(status).map(([path, reply]) => [`tea api --login Home repos/team/app/${path}`, reply])),
  }

  fakeHost(on, { commands, heads: { [ROOT]: 'a0', [TREE]: 'd4' } }, calls)
}

test('a combined commit status maps to a CI state', () => {
  expect(ciFromStatus({ state: 'pending', total_count: 0 })).toBeNull()
  expect(ciFromStatus({ state: 'pending', total_count: 2 })).toBe('running')
  expect(ciFromStatus({ state: 'failure', total_count: 2 })).toBe('failed')
  expect(ciFromStatus({ state: 'success', total_count: 1 })).toBe('passed')
})

test('a pull request whose branch was deleted is matched by the worktree tip', () => {
  const tips = [
    { name: 'main', head: 'a0' },
    { name: BRANCH, head: 'd4' },
  ]

  expect(branchOf({ number: 1, state: 'open', head: { ref: BRANCH, sha: 'zz' } }, tips)).toBe(BRANCH)
  expect(branchOf({ number: 2, state: 'closed', head: { ref: 'refs/pull/2/head', sha: 'd4' } }, tips)).toBe(BRANCH)
  expect(branchOf({ number: 3, state: 'closed', head: { ref: 'refs/pull/3/head', sha: 'ff' } }, tips)).toBeNull()
  expect(branchOf({ number: 4, state: 'open', head: { ref: 'feat/other', sha: 'd4' } }, tips)).toBeNull()
})

test('a CI status that cannot be read is drawn as unread, not as no CI', async ($, on) => {
  forgejoHost(on, { closed: CLOSED, status: { 'commits/d4/status': { exitCode: 1, stderr: 'timeout' } } })
  await startSession($)

  const ui = await openSidebar($)

  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe('CI ?')
  await ui.unmount()
})

test('a pull request the forge lists without a head commit is drawn as unread, and the band is not green', async ($, on) => {
  forgejoHost(on, { open: [OPEN] })
  await startSession($)

  const ui = await openSidebar($)
  const band = await mountBand($, 120)

  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe('CI ?')
  expect((await band.find({ type: 'Text', text: '● ' }))?.props.color).toBe('warning')
  await band.unmount()
  await ui.unmount()
})

test('a pull request whose commit has no CI is drawn as having none, and the band is not a warning for it', async ($, on) => {
  forgejoHost(on, { open: [{ ...OPEN, head: { ref: BRANCH, sha: 'd4' } }], status: { 'commits/d4/status': { stdout: JSON.stringify({ state: 'pending', total_count: 0 }) } } })
  await startSession($)

  const ui = await openSidebar($)
  const band = await mountBand($, 120)

  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe('no CI result')
  expect((await band.find({ type: 'Text', text: '● ' }))?.props.color).not.toBe('warning')
  await band.unmount()
  await ui.unmount()
})

test('a Forgejo host found through its tea login shows my merged pull request and its CI', async ($, on) => {
  const calls: string[] = []

  forgejoHost(on, { closed: CLOSED, status: { 'commits/d4/status': { stdout: JSON.stringify({ state: 'success', total_count: 1 }) } } }, calls)
  await startSession($)

  const ui = await openSidebar($)

  expect(calls.some(call => call.includes('commits/x9'))).toBe(false)
  expect((await ui.find({ type: 'Text', text: /^#7 / }))?.text).toBe('#7 merged')
  expect((await ui.find({ type: 'Text', text: /CI/ }))?.text).toBe('CI ✓')
  expect((await ui.find({ type: 'Text', text: /Forgejo/ }))?.text).toBe('Forgejo · read now')
  await ui.unmount()
})
