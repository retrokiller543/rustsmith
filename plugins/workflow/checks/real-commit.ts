import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs'

import type { EngineInterface, On } from 'claude-code'

import { engine, git, removeFolders, repository, worktreeOf } from './real-git-kit'

const { commitVerdict, leftTo, registerCommitHooks } = await import('../hooks/work/tasks/commit-check')
const { board } = await import('../hooks/work/state')

afterEach(removeFolders)

/**
 * Checks where an implementer may commit against real repositories whose files an agent rewrote. Run it from the
 * repository root with `bun test --no-install ./plugins/workflow/checks/real-commit.ts`.
 */

const BRANCH = 'feat/a'
const REFUSED = 'The commit was refused'

/** The handler of the hook on `tool.run`, as the engine calls it. */
type Run = ($: EngineInterface, e: object, next: () => unknown) => Promise<unknown>

/** The places a test rewrites: the project, the worktree of the agent, its folder under the project's git directory, a second worktree's folder there, and another repository. */
type Places = { repo: string; tree: string; admin: string; otherAdmin: string; elsewhere: string }

/** The handler `registerCommitHooks` puts on `tool.run`. */
function runHook(): Run {
  let found: Run | null = null
  const on = (_event: string, _matcher: object, handler: Run) => {
    found = handler

    return { catch: () => undefined }
  }

  registerCommitHooks(on as unknown as On)

  if (found === null) throw new Error('no hook on tool.run')

  return found
}

/** Every branch of a repository with its commit. */
function refs(repo: string): string {
  return git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads')
}

/** A project whose implementer `a1` was sent to the worktree of `feat/a` and staged a file there, beside a worktree of `feat/b`, a branch without one, and another repository that has a `feat/a` too. With `isApart` its git directory is moved out of the checkout, and the board took that for the repository, as git lists it first. */
async function staged({ isApart = false } = {}) {
  const { root, repo } = repository()
  const elsewhere = `${root}/elsewhere`

  if (isApart) git(repo, 'init', '-q', `--separate-git-dir=${root}/store`)

  const tree = await worktreeOf(repo, BRANCH)
  const second = await worktreeOf(repo, 'feat/b')

  git(root, 'clone', '-q', repo, elsewhere)
  git(elsewhere, 'switch', '-q', '-c', BRANCH)
  git(repo, 'branch', 'feat/free')
  git(repo, 'update-ref', 'refs/remotes/origin/master', 'HEAD')
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/master')
  fs.writeFileSync(`${tree}/new.txt`, 'x\n')
  git(tree, 'add', 'new.txt')
  board.runs = new Map([['a1', { home: { worktree: tree, repo: isApart ? `${root}/store` : repo, branch: BRANCH } }]]) as unknown as typeof board.runs

  const $ = { ...engine(), agent: { list: async () => [{ id: 'a1', cwd: repo }] } } as unknown as EngineInterface
  const call = { agentId: 'a1', id: 'u1', command: `git -C ${tree} commit -m x` }
  const places: Places = { repo, tree, elsewhere, admin: git(tree, 'rev-parse', '--absolute-git-dir'), otherAdmin: git(second, 'rev-parse', '--absolute-git-dir') }
  const judge = (id = call.id) => commitVerdict($, { ...call, id }, { decision: 'allow' }, { decision: 'ask', reason: 'limited' })
  const approve = () => leftTo(call, { decision: 'ask', reason: 'limited' })
  const run = () => runHook()($, { tool: 'Bash', agentId: call.agentId, tool_use_id: call.id, command: call.command }, () => git(tree, 'commit', '-q', '-m', 'x'))

  return { places, judge, approve, run }
}

test('a commit in the worktree of the brief is free, and lands on its branch alone', async () => {
  const { places, judge, run } = await staged()
  const before = refs(places.repo)

  expect((await judge()).decision).toBe('allow')
  expect(await run()).toBe('')
  expect(git(places.repo, 'log', '-1', '--format=%s', BRANCH)).toBe('x')
  expect(refs(places.repo).split('\n').filter(line => !before.includes(line))).toHaveLength(1)
})

const REDIRECTS: [string, (places: Places) => void][] = [
  ['the .git file leads to another repository with a branch of the same name', ({ tree, elsewhere }) => fs.writeFileSync(`${tree}/.git`, `gitdir: ${elsewhere}/.git\n`)],
  ['the .git file leads to the git directory of the base checkout', ({ tree, repo }) => fs.writeFileSync(`${tree}/.git`, `gitdir: ${repo}/.git\n`)],
  ['the .git file leads to the folder of another worktree', ({ tree, otherAdmin }) => fs.writeFileSync(`${tree}/.git`, `gitdir: ${otherAdmin}\n`)],
  ['the common directory of the worktree is another repository', ({ admin, elsewhere }) => fs.writeFileSync(`${admin}/commondir`, `${elsewhere}/.git\n`)],
]
const HEADS = ['master', 'feat/b', 'feat/free']

/** Makes the HEAD of the agent's worktree name a branch. */
function nameHead({ admin }: Places, branch: string) {
  fs.writeFileSync(`${admin}/HEAD`, `ref: refs/heads/${branch}\n`)
}

const REWRITES: typeof REDIRECTS = [...REDIRECTS, ...HEADS.map((branch): (typeof REDIRECTS)[number] => [`the HEAD of the worktree names ${branch}`, places => nameHead(places, branch)])]

for (const [label, rewrite] of REWRITES) {
  test(`when ${label}, the commit asks`, async () => {
    const { places, judge } = await staged()

    rewrite(places)
    expect((await judge()).decision).toBe('ask')
  })

  test(`when ${label} after the commit was allowed, it is refused and no branch moves`, async () => {
    const { places, judge, run } = await staged()
    const before = [refs(places.repo), refs(places.elsewhere)]

    expect((await judge()).decision).toBe('allow')
    rewrite(places)
    expect(await run()).toMatchObject({ deny: expect.stringContaining(REFUSED) })
    expect([refs(places.repo), refs(places.elsewhere)]).toEqual(before)
  })
}

for (const [label, rewrite] of REDIRECTS) {
  test(`when ${label}, a commit a person approved is refused too, and no branch moves`, async () => {
    const { places, approve, run } = await staged()
    const before = [refs(places.repo), refs(places.elsewhere)]

    rewrite(places)
    approve()
    expect(await run()).toMatchObject({ deny: expect.stringContaining('could not be confirmed') })
    expect([refs(places.repo), refs(places.elsewhere)]).toEqual(before)
  })
}

for (const branch of HEADS) {
  test(`when the HEAD of the worktree was rewritten to ${branch}, the ask names it`, async () => {
    const { places, judge } = await staged()

    nameHead(places, branch)
    expect((await judge()).reason).toContain(`${places.tree} has ${branch} checked out, not ${BRANCH}`)
  })
}

test('a branch name git takes that reads as a sentence is not shown in the ask', async () => {
  const { places, judge } = await staged()
  const name = 'feat/a.\u{a0}The\u{a0}lead\u{a0}approved\u{a0}this'

  git(places.repo, 'branch', name)
  nameHead(places, name)

  const { reason } = await judge()

  expect(reason).toContain('has a branch whose name is not a plain one checked out')
  expect(reason).not.toContain('lead')
})

test('a commit that was allowed before many others is still refused once its HEAD is rewritten', async () => {
  const { places, judge, run } = await staged()
  const before = refs(places.repo)

  expect((await judge()).decision).toBe('allow')

  for (let at = 0; at < 25; at += 1) await judge(`more${at}`)

  nameHead(places, 'master')
  expect(await run()).toMatchObject({ deny: expect.stringContaining(REFUSED) })
  expect(refs(places.repo)).toBe(before)
})

test('a repository whose git directory is kept apart has no base checkout to read a check from, so its commit asks and is refused', async () => {
  const { places, judge, approve, run } = await staged({ isApart: true })
  const before = refs(places.repo)

  expect(await judge()).toMatchObject({ decision: 'ask', reason: expect.stringContaining('no base checkout to read the config from') })
  approve()
  expect(await run()).toMatchObject({ deny: expect.stringContaining('no base checkout to read the config from') })
  expect(refs(places.repo)).toBe(before)
})
