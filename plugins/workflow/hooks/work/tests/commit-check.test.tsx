import { expect, test } from 'claude-code/testing'

import type { Verdict } from '../limits'
import { act, bash, begin, checks, COMMIT, CONFIG, HEAD_REF, judge, OTHER, registry, SENTENCE, UNPLAIN, type Setup, type Tree } from './commit-kit'
import { CHECK, FILE, RUN } from './config-kit'
import { ORIGIN_HEAD } from './git-kit'
import { BRANCH, ROOT, TREE, type Host, type Reply } from './fixtures'

const SWITCHED = 'feat/switched'
const GRANT: Verdict = { decision: 'allow', reason: 'forge grant G1: commit' }

test('without a config an implementer commits in its own worktree, and nothing is run first', async ($, on) => {
  const { ran, calls } = await begin($, on)

  expect(await bash($, COMMIT)).toBe('')
  expect(ran).toEqual([COMMIT])
  expect(checks(calls)).toBe(0)
})

test('a config without a commit check runs nothing first', async ($, on) => {
  const { ran, calls } = await begin($, on, { host: { files: { [FILE]: 'version = 1\n' } } })

  expect(await bash($, COMMIT)).toBe('')
  expect(ran).toEqual([COMMIT])
  expect(checks(calls)).toBe(0)
})

test('a check that passes in the worktree lets the commit run, and runs once', async ($, on) => {
  const { ran, calls } = await begin($, on, { inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG }, commands: { [RUN]: { exitCode: 1 } } } })

  expect(await bash($, COMMIT)).toBe('')
  expect(ran).toEqual([COMMIT])
  expect(checks(calls)).toBe(1)
})

test('a check that fails refuses the commit with the end of both outputs, without terminal codes', async ($, on) => {
  const stdout = `${'first line\n'.repeat(1_000)}\u001b[31mtest parse failed\u001b[0m\n    at a.ts\n`
  const { ran } = await begin($, on, { inTree: { [RUN]: { exitCode: 2, stdout, stderr: 'error: 1 test' } }, host: { files: { [FILE]: CONFIG } } })
  const refused = await bash($, COMMIT)

  expect(refused).toContain('failed with exit 2')
  expect(refused).toContain('\ntest parse failed\n    at a.ts\nerror: 1 test')
  expect(refused.length).toBeLessThan(4_000)
  expect(ran).toEqual([])
})

test('what a failed check printed keeps its lines and tabs and loses every character that is not seen or turns the text', async ($, on) => {
  const stdout = 'one\u{202e}\u{2066}\n\ttwo\u{200b}\u{ad}\u{2028} three\u{e0041}\u{7}\u{61c}\u{2800}\n'

  await begin($, on, { inTree: { [RUN]: { exitCode: 1, stdout, stderr: '\n' } }, host: { files: { [FILE]: CONFIG } } })

  expect(await bash($, COMMIT)).toMatch(/\none\n\ttwo three$/)
})

test('judging the permission of a commit runs no check', async ($, on) => {
  const { calls } = await begin($, on, { inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG } } })

  expect((await judge($, COMMIT)).decision).toBe('allow')
  expect(checks(calls)).toBe(0)
})

test('a config in the task worktree changes nothing: the check of the base checkout runs', async ($, on) => {
  const own = `${TREE}/.claude/workflow.toml`
  const { ran, calls } = await begin($, on, { inTree: { [RUN]: { exitCode: 1 }, 'sh -c true': {} }, host: { files: { [FILE]: CONFIG, [own]: 'version = 1\n[checks]\ncommit = "true"\n' } } })

  expect(await bash($, COMMIT)).toContain(`\`${CHECK}\` failed`)
  expect(calls).not.toContain('sh -c true')
  expect(ran).toEqual([])
})

test('a check that hangs is stopped after five minutes, and the commit is refused', async ($, on) => {
  const limits: (number | undefined)[] = []
  const afterCommand: Host['afterCommand'] = (line, { timeoutMs }) => {
    if (line !== RUN) return undefined

    limits.push(timeoutMs)

    return `$.process.run(sh) aborted: still running after ${timeoutMs}ms`
  }
  const { ran } = await begin($, on, { host: { files: { [FILE]: CONFIG }, afterCommand } })

  expect(await bash($, COMMIT)).toContain('ran longer than 5 minutes')
  expect(limits).toEqual([300_000])
  expect(ran).toEqual([])
})

test('with the sandbox on the check runs inside it, and the commit runs after it', async ($, on) => {
  const { ran, sandboxed } = await begin($, on, { inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG }, settings: { sandbox: { enabled: true } } } })

  expect(await bash($, COMMIT)).toBe('')
  expect(sandboxed).toEqual([RUN])
  expect(ran).toEqual([COMMIT])
})

test('settings that cannot be read refuse the commit with the reason, and no check runs', async ($, on) => {
  const { ran, calls } = await begin($, on, { inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG }, brokenSettings: 'settings are locked' } })

  expect(await bash($, COMMIT)).toContain('settings are locked')
  expect(checks(calls)).toBe(0)
  expect(ran).toEqual([])
})

test('a sandbox that is on but unavailable refuses the commit with the reason, on one line without hidden characters', async ($, on) => {
  const host = { files: { [FILE]: CONFIG }, settings: { sandbox: { enabled: true } }, unrunnable: { [RUN]: 'the sandbox\nis\u{202e} un\u{200b}available' } }
  const { ran } = await begin($, on, { host })
  const refused = await bash($, COMMIT)

  expect(refused).toContain('the sandbox is unavailable')
  expect(refused).not.toContain('\n')
  expect(ran).toEqual([])
})

const BAD_CONFIGS: [string, Partial<Host>, string][] = [
  ['malformed', { files: { [FILE]: 'version = 1\nbase = "main"\n' } }, 'line 2'],
  ['unreadable', { files: { [FILE]: CONFIG }, unreadable: [FILE] }, 'could not be read'],
]

for (const [label, host, reason] of BAD_CONFIGS) {
  test(`a config that is ${label} refuses the commit with the reason`, async ($, on) => {
    const { ran } = await begin($, on, { host })

    expect(await bash($, COMMIT)).toContain(reason)
    expect(ran).toEqual([])
  })
}

const OWN_RULES: Verdict[] = [{ decision: 'ask', reason: 'a rule of mine' }, { decision: 'deny', reason: 'a rule of mine' }]

for (const verdict of OWN_RULES) {
  test(`the person's own ${verdict.decision} on a commit stays, and no check runs`, async ($, on) => {
    const { ran, calls } = await begin($, on, { verdict, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG } } })

    expect(await judge($, COMMIT)).toMatchObject(verdict)
    expect(await bash($, COMMIT)).not.toBe('')
    expect(ran).toEqual([])
    expect(checks(calls)).toBe(0)
  })
}

test('a commit that was approved runs, with the check only when it is in the worktree of the agent', async ($, on) => {
  const { ran, calls } = await begin($, on, { verdict: { decision: 'ask' }, isApproved: true, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG } } })
  const inBase = `git -C ${ROOT} commit -m x`

  expect(await bash($, inBase)).toBe('')
  expect(checks(calls)).toBe(0)
  expect(await bash($, COMMIT)).toBe('')
  expect(checks(calls)).toBe(1)
  expect(ran).toEqual([inBase, COMMIT])
})

test('a commit a grant covers runs after the check, also on a branch that is not free', async ($, on) => {
  const { ran, calls } = await begin($, on, { verdict: GRANT, tree: { branch: SWITCHED }, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG } } })

  expect(await bash($, COMMIT)).toBe('')
  expect(checks(calls)).toBe(1)
  expect(ran).toEqual([COMMIT])
})

const ASKED: [string, Setup][] = [
  ['with a doubt of its own', { tree: { branch: SWITCHED } }],
  ['since the branch is registered elsewhere', { host: registry([act(BRANCH, OTHER)]) }],
]

for (const [label, setup] of ASKED) {
  test(`a commit the mod itself asked about, ${label}, runs after the check once a person approved it`, async ($, on) => {
    const { ran, calls } = await begin($, on, { isApproved: true, ...setup, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG }, ...setup.host } })

    expect((await judge($, COMMIT)).decision).toBe('ask')
    expect(await bash($, COMMIT)).toBe('')
    expect(checks(calls)).toBe(1)
    expect(ran).toEqual([COMMIT])
  })
}

/** When each switch happens: as the check runs, or as the permission asks for origin's default branch, which is after it read the branch. */
const SWITCHES: [string, string, string | null, Partial<Host>, string][] = [
  ['another branch checked out while the check runs', RUN, SWITCHED, { files: { [FILE]: CONFIG } }, `now has ${SWITCHED} checked out, not ${BRANCH}`],
  ['another branch checked out between the permission and the run', ORIGIN_HEAD, SWITCHED, {}, `now has ${SWITCHED} checked out, not ${BRANCH}`],
  ['a branch whose name reads as a sentence checked out between the permission and the run', ORIGIN_HEAD, SENTENCE, {}, `now has ${UNPLAIN} checked out, not ${BRANCH}`],
  ['a HEAD detached between the permission and the run', ORIGIN_HEAD, null, {}, `now has a detached HEAD checked out, not ${BRANCH}`],
]

for (const [label, trigger, branch, host, reason] of SWITCHES) {
  test(`${label} refuses the commit, naming both`, async ($, on) => {
    const tree: Tree = { branch: BRANCH }
    const afterCommand: Host['afterCommand'] = line => {
      if (line === trigger) tree.branch = branch

      return undefined
    }
    const { ran } = await begin($, on, { tree, inTree: { [RUN]: {} }, host: { ...host, afterCommand } })

    expect(await bash($, COMMIT)).toContain(`${TREE} ${reason}`)
    expect(ran).toEqual([])
  })
}

test('git failing once the check is over refuses the commit as not confirmed, and blames no change of the branch', async ($, on) => {
  const inTree: Record<string, Reply> = { [RUN]: {} }
  const afterCommand: Host['afterCommand'] = line => {
    if (line === RUN) inTree[HEAD_REF] = { exitCode: 128 }

    return undefined
  }
  const { ran } = await begin($, on, { inTree, host: { files: { [FILE]: CONFIG }, afterCommand } })
  const refused = await bash($, COMMIT)

  expect(refused).toContain(`could not be confirmed: ${TREE}`)
  expect(refused).toContain('try again')
  expect(refused).not.toContain('now has')
  expect(ran).toEqual([])
})

test('a commit that cannot be checked when it is about to run is refused', async ($, on) => {
  const { ran } = await begin($, on, { listsUntil: 1 })

  expect(await bash($, COMMIT)).toContain('could not be checked')
  expect(ran).toEqual([])
})
