import type { EngineInterface, On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { Verdict } from '../limits'
import { board } from '../state'
import { commitVerdict, leftTo, registerCommitHooks } from '../tasks/commit-check'
import { treeEntry } from './commit-kit'
import { ROOT } from './fixtures'
import { BRANCH, LIST, listing, MAIN, OWN, stub, TREE } from './git-kit'

const ALLOW: Verdict = { decision: 'allow' }
const ASK: Verdict = { decision: 'ask', reason: 'limited' }
const RAN = 'the commit ran'

/** The handler of the hook on `tool.run`, as the engine calls it. */
type Run = ($: EngineInterface, e: object, next: () => unknown) => Promise<unknown>

/** An implementer `a1` in the worktree of `BRANCH`, with the judging and the running of its commits apart, so that others can be judged in between; `switchTo` checks out another branch, and `run` may be given an agent nobody knows. */
function commits() {
  const replies = { ...OWN, [LIST]: { stdout: listing(MAIN, treeEntry(TREE, BRANCH)) }, 'git symbolic-ref refs/remotes/origin/HEAD': { stdout: 'refs/remotes/origin/master\n' } }
  const $ = { ...stub(replies, { dirs: [ROOT] }).$, store: { get: async () => undefined }, agent: { list: async () => [{ id: 'a1', cwd: ROOT }] } } as unknown as EngineInterface
  const command = `git -C ${TREE} commit -m x`
  let hook: Run = async () => undefined
  const on = (_event: string, _matcher: object, handler: Run) => {
    hook = handler

    return { catch: () => undefined }
  }

  registerCommitHooks(on as unknown as On)
  board.runs = new Map([['a1', { home: { worktree: TREE, repo: ROOT, branch: BRANCH } }]]) as unknown as typeof board.runs

  return {
    judge: (id: string) => commitVerdict($, { agentId: 'a1', id, command }, ALLOW, ASK),
    approve: (id: string) => leftTo({ agentId: 'a1', id, command }, ASK),
    run: (id: string, agentId = 'a1') => hook($, { tool: 'Bash', agentId, tool_use_id: id, command }, () => RAN),
    switchTo: (branch: string) => Object.assign(replies, { [LIST]: { stdout: listing(MAIN, treeEntry(TREE, branch)) }, 'git symbolic-ref HEAD': { stdout: `refs/heads/${branch}\n` } }),
  }
}

/** Judges more commits than the mod remembers. */
async function flood(judge: (id: string) => unknown) {
  for (let at = 0; at < 25; at += 1) await judge(`more${at}`)
}

test('a commit let through by itself whose record was pushed out is still held to its branch, not taken for an approved one', async () => {
  const { judge, run, switchTo } = commits()

  expect(await judge('u1')).toEqual(ALLOW)
  await flood(judge)
  switchTo('release/1')

  expect(await run('u1')).toMatchObject({ deny: expect.stringContaining(`has release/1 checked out, not ${BRANCH}`) })
})

test('a commit whose record was pushed out runs while it is still free', async () => {
  const { judge, run } = commits()

  await judge('u2')
  await flood(judge)

  expect(await run('u2')).toBe(RAN)
})

test('an approved commit runs on another branch by its record, and is refused when that was pushed out', async () => {
  const { approve, run, switchTo } = commits()

  switchTo('feat/switched')
  approve('u3')
  expect(await run('u3')).toBe(RAN)

  approve('u4')
  await flood(approve)
  expect(await run('u4')).toMatchObject({ deny: expect.stringContaining('The commit was refused') })
})

test('a commit without a record of an agent that is no implementer is none of the mod', async () => {
  const { run, switchTo } = commits()

  switchTo('release/1')

  expect(await run('u5', 'reviewer')).toBe(RAN)
})
