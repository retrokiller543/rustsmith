import { expect, test } from 'claude-code/testing'

import { itemsKey } from '../items/registry'
import { act, bash, begin, checks, COMMIT, CONFIG, HEAD_REF, IN_OTHER, judge, OTHER, OTHER_BRANCH, PLAIN, plan, registry, SENTENCE, treeEntry, UNPLAIN, type Setup } from './commit-kit'
import { FILE, RUN } from './config-kit'
import { BRANCH, COMMON_DIR, ROOT, TREE, type TestEngine } from './fixtures'
import { entry, LIST, listing, ORIGIN_HEAD } from './git-kit'

const LIMITED = 'An implementer may not commit without your approval, and no forge grant covers this command.'
/** What an agent can choose and no sentence of the mod may repeat: hidden characters, where a worktree's `.git` file leads, and what git printed. */
const CHOSEN = /[\u{200b}\u{202e}\u{2028}]|elsewhere|the list is/u

/** Expects a command of implementer `a1` to ask as every limited one does, with `doubt` as what could not be told when given, and not to run while nobody approves it. */
async function expectAsked($: TestEngine, ran: readonly string[], command: string, doubt?: string) {
  const { decision, reason } = await judge($, command)

  expect(decision).toBe('ask')

  if (doubt === undefined) {
    expect(reason).toBe(LIMITED)
  } else {
    expect(reason).toContain(`${LIMITED} Whether the agent may make it by itself could not be confirmed: `)
    expect(reason).toContain(doubt)
  }

  expect(await bash($, command)).not.toBe('')
  expect(ran).toEqual([])
}

/** The listing of the repository with these entries after its base checkout. */
function listed(...trees: string[][]): Setup {
  return { host: { commands: { [LIST]: { stdout: listing(entry(ROOT, 'main'), ...trees) } } } }
}

test('a commit that names no folder is free when the shell of the agent starts in its worktree', async ($, on) => {
  const { ran } = await begin($, on, { agent: { cwd: TREE } })

  expect(await bash($, PLAIN)).toBe('')
  expect(ran).toEqual([PLAIN])
})

const BARE = { [LIST]: { stdout: listing([`worktree ${ROOT}.git`, 'bare'], entry(TREE, BRANCH)) }, [COMMON_DIR]: { stdout: `${ROOT}.git\n` } }
const ELSEWHERE: [string, string, Setup][] = [
  ['that names no folder while the shell of the agent starts in the base checkout', PLAIN, {}],
  ['in another worktree', IN_OTHER, {}],
  ['in the base checkout', `git -C ${ROOT} commit -m x`, {}],
  ['in the base checkout when the brief names that as the worktree', `git -C ${ROOT} commit -m x`, { worktree: ROOT, host: { commands: { [HEAD_REF]: { stdout: 'refs/heads/feat/base\n' }, [LIST]: { stdout: listing(entry(ROOT, 'feat/base')) } } } }],
  ['in a folder inside the worktree', `git -C ${TREE}/src commit -m x`, {}],
  ['on a HEAD that was detached from the start', IN_OTHER, { worktree: OTHER, lateTree: { path: OTHER } }],
  ['on a protected branch', IN_OTHER, { worktree: OTHER, lateTree: { path: OTHER, branch: 'release/1' } }],
  ['on the default branch of origin', COMMIT, { host: { commands: { [ORIGIN_HEAD]: { stdout: `refs/remotes/origin/${BRANCH}\n` } } } }],
  ['on a branch another worktree has too', COMMIT, listed(entry(TREE, BRANCH), entry(OTHER, BRANCH))],
  ['in a bare repository', COMMIT, { host: { commands: BARE } }],
  ['in a worktree registered for another branch', COMMIT, { host: registry([act(OTHER_BRANCH, TREE)]) }],
  ['on a branch registered to another worktree', COMMIT, { host: registry([act(BRANCH, OTHER)]) }],
  ['on a branch a plan registered to another worktree', COMMIT, { host: registry([plan(BRANCH, OTHER)]) }],
  ['by an agent an implementer started', COMMIT, { agent: { parentId: 'a1' } }],
  ['by an agent that any other agent started', COMMIT, { agent: { parentId: 'helper' } }],
]

for (const [label, command, setup] of ELSEWHERE) {
  test(`a commit ${label} is limited as before`, async ($, on) => {
    const { ran } = await begin($, on, setup)

    await expectAsked($, ran, command)
  })
}

const UNNAMED: [string, Setup][] = [
  ['only mentions the worktree', { worktree: null }],
  ['names it in a quoted line alone', { worktree: null, brief: `Build T2.\n> **Worktree:** ${TREE}` }],
  ['names another one too', { brief: `**Worktree:** ${OTHER}`, host: { moreTrees: [{ path: OTHER, branch: OTHER_BRANCH }] } }],
  ['names a folder inside it', { worktree: `${TREE}/src` }],
]

for (const [label, setup] of UNNAMED) {
  test(`when the brief ${label}, a commit asks, saying that no check will run, and every other command asks as before`, async ($, on) => {
    const { ran } = await begin($, on, setup)
    const { decision, reason } = await judge($, COMMIT)

    expect(decision).toBe('ask')
    expect(reason).toBe(`${LIMITED} The mod does not know which worktree its brief named, so the project's check will not run.`)
    await expectAsked($, ran, `${COMMIT} --amend`)
  })
}

test('a slash at the end of the worktree, in the brief and in the command, changes nothing', async ($, on) => {
  const command = `git -C ${TREE}/ commit -m x`
  const { ran, calls } = await begin($, on, { worktree: `${TREE}/`, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG } } })

  expect(await bash($, command)).toBe('')
  expect(checks(calls)).toBe(1)
  expect(ran).toEqual([command])
})

test('an approved commit in a bare repository runs, with no check, since it has no config', async ($, on) => {
  const { ran, calls } = await begin($, on, { verdict: { decision: 'ask' }, isApproved: true, host: { files: { [FILE]: CONFIG }, commands: BARE } })

  expect(await bash($, COMMIT)).toBe('')
  expect(checks(calls)).toBe(0)
  expect(ran).toEqual([COMMIT])
})

const OTHER_FORMS = ['commit --amend -m x', 'commit --no-verify -m x', 'commit -a -m x', 'commit -m x && git push']

for (const form of OTHER_FORMS) {
  test(`${form} in the own worktree is limited as before`, async ($, on) => {
    const { ran } = await begin($, on)

    await expectAsked($, ran, `git -C ${TREE} ${form}`)
  })
}

const NO_LISTING = { exitCode: 128, stderr: 'fatal: the list is\u{202e} lo\u{200b}cked' }
const UNPLACED: [string, string, () => Setup][] = [
  ['the worktree leads to another repository', 'is not a worktree of', () => ({ inTree: { [COMMON_DIR]: { stdout: '/elsewhere/.git\n' } } })],
  ['the worktree leads to another repository with a detached HEAD', 'is not a worktree of', () => ({ tree: { branch: null }, inTree: { [COMMON_DIR]: { stdout: '/elsewhere/.git\n' } } })],
  ['the worktree has another branch than its repository lists', 'but it has refs/heads/main checked out', () => ({ inTree: { [HEAD_REF]: { stdout: 'refs/heads/main\n' } } })],
  ['the worktree has a branch whose name reads as a sentence', `but it has ${UNPLAIN} checked out`, () => ({ inTree: { [HEAD_REF]: { stdout: `refs/heads/${SENTENCE}\n` } } })],
  ['the repository is kept apart from its checkout', 'no base checkout to read the config from', () => ({ host: { commands: { [COMMON_DIR]: { stdout: `${ROOT}\n` } } } })],
  ['git cannot read the branch of the worktree', 'no branch git can read', () => ({ inTree: { [HEAD_REF]: { exitCode: 128 } } })],
  ['the repository does not list the worktree, whatever git says inside it', `does not list ${TREE} once`, () => ({ ...listed(entry(OTHER, OTHER_BRANCH)), inTree: { [LIST]: { stdout: listing(entry(ROOT, 'main'), entry(TREE, BRANCH)) } } })],
  ['the repository lists the worktree twice', `does not list ${TREE} once`, () => listed(entry(TREE, BRANCH), treeEntry(TREE, null))],
  ['the base checkout is another one than the board knew', `does not name ${ROOT} as the base checkout`, () => ({ host: { commands: { [LIST]: { stdout: listing(entry('/elsewhere', 'main'), entry(TREE, BRANCH)) } } } })],
  ['a setting makes the repository look like a bare one', `does not name ${ROOT} as the base checkout`, () => ({ host: { commands: { [LIST]: { stdout: listing([`worktree ${ROOT}`, 'bare'], entry(TREE, BRANCH)) } } } })],
  ['git cannot list the worktrees', `git could not list the worktrees of ${ROOT}`, () => ({ host: { commands: { [LIST]: NO_LISTING, 'git worktree list --porcelain': NO_LISTING } } })],
]

for (const [label, reason, setup] of UNPLACED) {
  test(`when ${label}, a commit asks with that as the reason`, async ($, on) => {
    const { ran } = await begin($, on, setup())

    await expectAsked($, ran, COMMIT, reason)
    expect((await judge($, COMMIT)).reason).not.toMatch(CHOSEN)
  })

  test(`when ${label}, an approved commit is refused, naming that, and no check runs`, async ($, on) => {
    const { host, ...rest } = setup()
    const { ran, calls } = await begin($, on, { verdict: { decision: 'ask' }, isApproved: true, ...rest, host: { files: { [FILE]: CONFIG }, ...host } })
    const refused = await bash($, COMMIT)

    expect(refused).toContain('could not be confirmed')
    expect(refused).toContain(reason)
    expect(refused).toContain(TREE)
    expect(refused).not.toMatch(CHOSEN)
    expect(ran).toEqual([])
    expect(checks(calls)).toBe(0)
  })
}

const UNSURE: [string, string, Setup][] = [
  ['the default branch of origin is unknown', 'The default branch of origin is not known here', { host: { commands: { [ORIGIN_HEAD]: { exitCode: 1 } } } }],
  ['the stored work items are of another version', 'the work items of', { host: { store: { [itemsKey(ROOT)]: { version: 9 } } } }],
  ['one stored work item does not read', 'the work items of', { host: registry([act(BRANCH, TREE)], [{ kind: 'plan', stacks: 'new shape' }]) }],
  ['the worktree has another branch than when the agent started', `has feat/switched checked out, not ${BRANCH}`, { tree: { branch: 'feat/switched' } }],
  ['it has a protected one instead', `has release/1 checked out, not ${BRANCH}`, { tree: { branch: 'release/1' } }],
  ['it has the one of another worktree instead', `has ${OTHER_BRANCH} checked out, not ${BRANCH}`, { tree: { branch: OTHER_BRANCH } }],
  ['it has one registered to another worktree instead', `has feat/held checked out, not ${BRANCH}`, { tree: { branch: 'feat/held' }, host: registry([act('feat/held', OTHER)]) }],
  ['it has a detached HEAD instead', `has a detached HEAD checked out, not ${BRANCH}`, { tree: { branch: null } }],
  ['it has one whose name reads as a sentence instead', `has ${UNPLAIN} checked out, not ${BRANCH}`, { tree: { branch: SENTENCE } }],
]

for (const [label, reason, setup] of UNSURE) {
  test(`while ${label}, a commit asks with that as the reason`, async ($, on) => {
    const { ran } = await begin($, on, setup)

    await expectAsked($, ran, COMMIT, reason)
  })

  test(`while ${label}, an approved commit runs after the check`, async ($, on) => {
    const { ran, calls } = await begin($, on, { verdict: { decision: 'ask' }, isApproved: true, ...setup, inTree: { [RUN]: {} }, host: { files: { [FILE]: CONFIG }, ...setup.host } })

    expect(await bash($, COMMIT)).toBe('')
    expect(checks(calls)).toBe(1)
    expect(ran).toEqual([COMMIT])
  })
}

test('an agent the host does not list asks for its commit, with that as the reason', async ($, on) => {
  const { ran } = await begin($, on, { agent: { id: 'a2' } })

  await expectAsked($, ran, COMMIT, 'agent a1 is not listed')
})

test('a registered branch may be committed to in its own worktree', async ($, on) => {
  const { ran } = await begin($, on, { host: registry([act(BRANCH, TREE), plan(OTHER_BRANCH, OTHER)]) })

  expect(await bash($, COMMIT)).toBe('')
  expect(ran).toEqual([COMMIT])
})

test('a worktree made after the board was read is known once an implementer is sent there, so it may commit', async ($, on) => {
  const { ran } = await begin($, on, { worktree: OTHER, lateTree: { path: OTHER, branch: OTHER_BRANCH } })

  expect(await bash($, IN_OTHER)).toBe('')
  expect(ran).toEqual([IN_OTHER])
})
