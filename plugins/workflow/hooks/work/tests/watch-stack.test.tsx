import { expect, test } from 'claude-code/testing'

import type { Reply, TestEngine, TestOn } from './fixtures'
import { BRANCH, fakeHost, LEDGER, REQUEST, TREE } from './fixtures'
import { mountBand, openSidebar, startSession } from './session-kit'
import { json, TIP, tip, watched } from './watch-kit'

const NEXT = 'feat/43-next'

function view(state: string, commit: string, checks: string[]): Reply {
  return { stdout: JSON.stringify({ state, isDraft: false, commit, checks }) }
}

function requestFor(handledThrough: number, ...pulls: Array<Record<string, unknown>>): string {
  return JSON.stringify({ pulls, handledThrough, pending: [] })
}

const COMMANDS: Record<string, Reply> = {
  'git remote get-url origin': { stdout: 'git@github.com:team/app.git\n' },
  'gh pr list': { stdout: '[]' },
  'gh pr view 12 ': view('OPEN', 'c1', ['FAILURE']),
  'gh pr view 13 ': view('MERGED', 'd1', ['SUCCESS']),
  [TIP]: tip('m1'),
  'gh api --hostname github.com --paginate --slurp repos/team/app/': { stdout: '[[]]' },
}
const STACK = requestFor(
  0,
  { number: 12, branch: BRANCH, worktree: TREE },
  { number: 13, branch: NEXT, worktree: TREE },
)
const BOTH_SEEN = JSON.stringify({
  seq: 0,
  wokeThrough: 0,
  pulls: [
    { number: 12, seen: [], state: 'open', ci: 'running', commit: 'c1', checkedAt: 0 },
    { number: 13, seen: [], state: 'open', ci: 'passed', commit: 'd1', checkedAt: 0 },
  ],
  events: [],
})

test('a request listing a stack starts watching every pull request in it at once', async ($, on) => {
  const trace = fakeHost(on, { commands: COMMANDS, files: { [REQUEST]: STACK } })

  await startSession($)

  const ui = await openSidebar($)
  const band = await mountBand($)

  expect(trace.toasts).toEqual(['Watching PR #12, #13'])
  expect(trace.prompts).toEqual([])
  expect((await ui.findAll({ type: 'Text', text: /^Watching #/ })).map(text => text.text)).toEqual(['Watching #12', 'Watching #13'])
  expect((await band.find({ type: 'Text', text: /watching/ }))?.text).toContain('watching 2 PRs 1 CI failed 1 ended')
  await band.unmount()
  await ui.unmount()
})

test('news on two pull requests wakes the session once, naming each', async ($, on) => {
  const trace = fakeHost(on, { commands: COMMANDS, files: { [REQUEST]: STACK, [LEDGER]: BOTH_SEEN } })

  await startSession($)
  await (await openSidebar($)).unmount()

  const ledger = JSON.parse(trace.files.get(LEDGER) ?? '{}')
  const band = await mountBand($)

  expect(ledger.events.map((event: { number: number; kind: string }) => [event.number, event.kind])).toEqual([
    [12, 'ci'],
    [13, 'ended'],
  ])
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain(`PR #12 ("${BRANCH}"): CI failed on c1`)
  expect(trace.prompts[0]).toContain(`PR #13 ("${NEXT}"): the pull request was merged`)
  expect(trace.prompts[0]).toContain('set handledThrough to 2')
  expect((await band.find({ type: 'Text', text: /watching/ }))?.text).toContain('watching 2 PRs 1 CI failed 1 ended 2 new')
  await band.unmount()
})

test('a ledger from before several pull requests is read again quietly, numbering above what was handled', async ($, on) => {
  const old = JSON.stringify({ number: 12, seen: [], state: 'open', ci: 'running', commit: 'c0', seq: 3, wokeThrough: 3, checkedAt: 0, events: [] })
  const single = JSON.stringify({ number: 12, branch: BRANCH, worktree: TREE, handledThrough: 3, pending: [] })
  const trace = fakeHost(on, { commands: COMMANDS, files: { [REQUEST]: single, [LEDGER]: old } })

  await startSession($)
  await (await openSidebar($)).unmount()

  const ledger = JSON.parse(trace.files.get(LEDGER) ?? '{}')

  expect(ledger.seq).toBe(3)
  expect(ledger.pulls.map((pull: { number: number }) => pull.number)).toEqual([12])
  expect(trace.prompts).toEqual([])
})

test('a pull request that cannot be read says why while the others are still watched', async ($, on) => {
  const request = requestFor(0, { number: 12, branch: BRANCH, worktree: TREE }, { number: 14, branch: 'feat/x', repo: 'acme/app' })
  const trace = fakeHost(on, { commands: COMMANDS, files: { [REQUEST]: request } })

  await startSession($)

  const ui = await openSidebar($)
  const band = await mountBand($)

  expect(trace.toasts).toEqual(['Watching PR #12'])
  expect((await ui.find({ type: 'Text', text: /cannot read repo/ }))?.text).toBe(
    '  watch: cannot read repo "acme/app"; write it as host/owner/repo',
  )
  expect((await band.findAll({ type: 'Text', text: /#14 watch/ })).length).toBe(1)
  await band.unmount()
  await ui.unmount()
})

function seenAt(updatedAt: string): string {
  return JSON.stringify({
    seq: 0,
    wokeThrough: 0,
    pulls: [{ number: 12, seen: [], state: 'open', ci: 'passed', commit: 'c1', updatedAt, checkedAt: 0, readAt: Date.now() }],
    events: [],
  })
}

const SINGLE = requestFor(0, { number: 12, branch: BRANCH, worktree: TREE })
const AT_T1: Record<string, Reply> = { ...COMMANDS, 'gh pr view 12 ': { stdout: JSON.stringify({ state: 'OPEN', isDraft: false, commit: 'c1', checks: ['SUCCESS'], updatedAt: 'T1' }) } }
const ACTIVITY_READ = 'gh api --hostname github.com --paginate --slurp repos/team/app/'
/** The call the board makes for the pull requests of the repository, beside those of the watch. */
const BOARD_READ = 'gh pr list'

test('a check of a pull request the forge reports unchanged makes exactly one call', async ($, on) => {
  const calls: string[] = []

  fakeHost(on, { commands: AT_T1, files: { [REQUEST]: SINGLE, [LEDGER]: seenAt('T1') } }, calls)
  await startSession($)
  await (await openSidebar($)).unmount()

  const made = calls.filter(call => call.startsWith('gh ') && !call.startsWith(BOARD_READ))

  expect(made.map(call => call.slice(0, 'gh pr view 12'.length))).toEqual(['gh pr view 12'])
})

test('a pull request the forge reports changed has its comments and reviews read again', async ($, on) => {
  const calls: string[] = []

  fakeHost(on, { commands: AT_T1, files: { [REQUEST]: SINGLE, [LEDGER]: seenAt('T0') } }, calls)
  await startSession($)
  await (await openSidebar($)).unmount()

  expect(calls.filter(call => call.startsWith(ACTIVITY_READ))).toHaveLength(3)
})

/** The kinds of the events of two checks when the newest commit of the base of pull request 12 moved from `m1` to `m2`, its activity was last read at `readAt`, and the request names these pull requests beside it. */
async function moved($: TestEngine, on: TestOn, { base, readAt = 0 }: { base: string; readAt?: number }, ...beside: Array<Record<string, unknown>>): Promise<string[]> {
  const pull = (number: number, at: string) => ({ number, seen: [], state: 'open', ci: 'passed', commit: 'c1', failing: [], isConflicted: null, base: at, baseCommit: 'm1', updatedAt: 'T1', checkedAt: 0, readAt })
  const view = { state: 'OPEN', isDraft: false, commit: 'c1', checks: ['SUCCESS'], updatedAt: 'T1' }
  const answers = {
    ...COMMANDS,
    'gh pr view 12 ': json({ ...view, base }),
    'gh pr view 13 ': json({ ...view, base: 'master' }),
    [TIP]: tip('m2'),
  }
  const { events } = await watched($, on, [answers, answers], {
    request: requestFor(0, { number: 12, branch: BRANCH, worktree: TREE }, ...beside),
    ledger: JSON.stringify({ seq: 0, wokeThrough: 0, pulls: [pull(12, base), ...beside.map(() => pull(13, 'master'))], events: [] }),
  })

  return events.map(event => `${event.number} ${event.kind}`)
}

test('new commits on the branch of another watched pull request of the repository move the base, once, when the activity is read', async ($, on) => {
  expect(await moved($, on, { base: NEXT }, { number: 13, branch: NEXT, worktree: TREE })).toEqual(['12 base-moved'])
})

test('new commits on the base are not looked for while the activity was read lately', async ($, on) => {
  expect(await moved($, on, { base: NEXT, readAt: Date.now() }, { number: 13, branch: NEXT, worktree: TREE })).toEqual([])
})

test('the repository is the same one however its name is written', async ($, on) => {
  expect(await moved($, on, { base: NEXT }, { number: 13, branch: NEXT, repo: 'GitHub.com/Team/App' })).toEqual(['12 base-moved'])
})

test('a branch of the same name in another repository is not the base', async ($, on) => {
  expect(await moved($, on, { base: NEXT }, { number: 13, branch: NEXT, repo: 'github.com/other/app' })).toEqual([])
})

test('a pull request is not stacked on itself, though its base in another repository has the name of its branch', async ($, on) => {
  expect(await moved($, on, { base: BRANCH })).toEqual([])
})
