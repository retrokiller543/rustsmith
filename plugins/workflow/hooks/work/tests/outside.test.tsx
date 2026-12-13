import { expect, test } from 'claude-code/testing'

import { parseWorktrees } from '../local'
import { parseRepo } from '../origin'
import type { Reply } from './fixtures'
import { BRANCH, fakeHost, LEDGER, REQUEST, ROOT, TREE } from './fixtures'
import { mountBand, openSidebar, startSession } from './session-kit'
import { TIP, tip } from './watch-kit'

const PARENT = '/work'
const LIB = '/work/lib'
const APP_WORKTREES = [`worktree ${ROOT}`, 'HEAD a0', 'branch refs/heads/main', '', `worktree ${TREE}`, 'HEAD b2', `branch refs/heads/${BRANCH}`, ''].join('\n')
const LIB_WORKTREES = [`worktree ${LIB}`, 'HEAD c3', 'branch refs/heads/master', ''].join('\n')
const APP_PULL_REQUEST = {
  number: 12,
  state: 'OPEN',
  isDraft: false,
  url: 'https://github.com/acme/app/pull/12',
  branch: BRANCH,
  commit: 'b2',
  comments: 0,
  checks: ['SUCCESS'],
}
const IN_APP: Record<string, Reply> = {
  'git worktree list --porcelain': { stdout: APP_WORKTREES },
  'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
}
const IN_LIB: Record<string, Reply> = {
  'git worktree list --porcelain': { stdout: LIB_WORKTREES },
  'git remote get-url origin': { stdout: 'git@github.com:acme/lib.git\n' },
}
const IN_TREE: Record<string, Reply> = {
  ...IN_APP,
  'git status --porcelain': { stdout: ' M src/a.rs\n?? src/b.rs\n' },
  'git rev-list --count HEAD --not --remotes': { stdout: '1\n' },
}
const WATCH_READS: Record<string, Reply> = {
  'gh pr list': { stdout: '[]' },
  'gh pr view 12 --repo github.com/acme/app': {
    stdout: JSON.stringify({ state: 'OPEN', isDraft: false, commit: 'b2', checks: ['SUCCESS'] }),
  },
  [TIP]: tip('m1'),
  'gh api --hostname github.com --paginate --slurp repos/acme/app/': { stdout: '[[]]' },
}
const REQUEST_IN_TREE = JSON.stringify({ number: 12, branch: BRANCH, worktree: TREE, handledThrough: 0, pending: [] })

test('worktree listings and named repositories parse into paths, branches and origins', () => {
  expect(parseWorktrees(`${APP_WORKTREES}\nworktree /work/bare.git\nbare\n`)).toEqual([
    { path: ROOT, branch: 'main' },
    { path: TREE, branch: BRANCH },
  ])
  expect(parseWorktrees('worktree /work/app\nHEAD a0\ndetached\n')).toEqual([{ path: '/work/app', branch: null }])
  expect(parseRepo('github.com/acme/app')).toEqual({ host: 'github.com', owner: 'acme', repo: 'app' })
  expect(parseRepo('git@git.example.org:team/app.git')).toEqual({ host: 'git.example.org', owner: 'team', repo: 'app' })
  expect(parseRepo('acme/app')).toBeNull()
})

test('a session started above several repositories shows each with its own worktrees and pull requests', async ($, on) => {
  const calls: string[] = []

  fakeHost(
    on,
    {
      cwd: PARENT,
      engineRepo: null,
      dirs: { [PARENT]: ['app', 'lib', 'notes'] },
      gitDirs: [ROOT, LIB],
      commandsIn: { [ROOT]: IN_APP, [TREE]: IN_TREE, [LIB]: IN_LIB },
      commands: {
        'gh pr list --repo github.com/acme/app': { stdout: JSON.stringify([APP_PULL_REQUEST]) },
        'gh pr list --repo github.com/acme/lib': { stdout: '[]' },
      },
    },
    calls,
  )

  await startSession($, PARENT)

  const ui = await openSidebar($)
  const band = await mountBand($)

  expect((await ui.findAll({ type: 'Text', text: /^(main|feat\/42-tz|master) · / })).map(text => text.text)).toEqual(['main · app', 'feat/42-tz · app', 'master · lib'])
  expect((await ui.find({ type: 'Text', text: /^#12 / }))?.text).toBe('#12 open')
  expect((await ui.find({ type: 'Text', text: /changed/ }))?.text).toBe('2 changed')
  expect(await ui.findAll({ type: 'Text', text: /GitHub · read now$/ })).toHaveLength(2)
  expect(calls.some(call => call.startsWith('gh pr list --repo github.com/acme/lib'))).toBe(true)
  expect((await band.find({ type: 'Text', text: /worktree/ }))?.text).toBe('2 repos · 3 worktrees · 1 open PR')
  await band.unmount()
  await ui.unmount()
})

test('a folder with no repository in or right below it says so', async ($, on) => {
  fakeHost(on, { cwd: '/work/empty', engineRepo: null, commands: {} })

  await startSession($, '/work/empty')

  const ui = await openSidebar($)

  expect((await ui.find({ type: 'Text', text: /^No git repository/ }))?.text).toBe(
    'No git repository in /work/empty or the folders right below it.',
  )
  await ui.unmount()
})

test('the watch reads the repository of its own worktree, not the first one on the board', async ($, on) => {
  const calls: string[] = []
  const trace = fakeHost(
    on,
    {
      cwd: PARENT,
      engineRepo: null,
      dirs: { [PARENT]: ['lib'] },
      gitDirs: [LIB],
      commandsIn: { [LIB]: IN_LIB, [ROOT]: IN_APP, [TREE]: IN_TREE },
      commands: WATCH_READS,
      files: { [REQUEST]: REQUEST_IN_TREE },
    },
    calls,
  )

  await startSession($, PARENT)

  const ui = await openSidebar($)

  expect(trace.toasts).toEqual(['Watching PR #12'])
  expect(JSON.parse(trace.files.get(LEDGER) ?? '{}').pulls[0].commit).toBe('b2')
  expect(calls.some(call => call.startsWith('gh pr view 12 --repo github.com/acme/lib'))).toBe(false)
  expect((await ui.findAll({ type: 'Text', text: /^(main|feat\/42-tz|master) · / })).map(text => text.text)).toEqual(['master · lib', 'main · app', 'feat/42-tz · app'])
  await ui.unmount()
})

test('a watch with no local checkout reads the repository the request names', async ($, on) => {
  const request = JSON.stringify({ number: 12, branch: BRANCH, repo: 'github.com/acme/app', handledThrough: 0, pending: [] })
  const trace = fakeHost(on, { cwd: PARENT, engineRepo: null, commands: WATCH_READS, files: { [REQUEST]: request } })

  await startSession($, PARENT)
  await (await openSidebar($)).unmount()

  expect(trace.toasts).toEqual(['Watching PR #12'])
  expect(JSON.parse(trace.files.get(LEDGER) ?? '{}').pulls[0].ci).toBe('passed')
})

test('a watch whose repository cannot be found says why in the band', async ($, on) => {
  const request = JSON.stringify({ number: 12, branch: BRANCH, handledThrough: 0, pending: [] })

  fakeHost(on, { cwd: PARENT, engineRepo: null, commands: {}, files: { [REQUEST]: request } })

  await startSession($, PARENT)
  await (await openSidebar($)).unmount()

  const band = await mountBand($)

  expect((await band.find({ type: 'Text', text: /watching/ }))?.text).toBe(
    'watching #12 · watch: no repository found; set worktree or repo in the request',
  )
  await band.unmount()
})
