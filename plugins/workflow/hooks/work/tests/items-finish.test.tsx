import { expect, test } from 'claude-code/testing'

import { reviewsKey } from '../items/review'
import { act, bothBranches, CORE, finishing, LATER, left, merge, passed, stageNow, UI, world } from './finish-kit'
import { lines, ROOT, type Trace } from './fixtures'
import { shownText, titles, openInbox } from './inbox-kit'
import { BOTTOM, DRAFT, FOLDER, registered, SLUG, UPPER, work } from './items-kit'
import { gate, UPPER_FOLDER } from './registered-kit'
import { spawnImplementer, spawnReviewer } from './session-kit'
import { gateRow } from './status-kit'
import { slug } from '../view/inbox'

/** The texts of plans the store still holds for the person's approvals. */
function approvals(trace: Trace): unknown[] {
  return (trace.store.get(reviewsKey(ROOT)) as { reviews: unknown[] }).reviews
}

test('a plan whose pull requests are all green is handed off with a summary of each, also when done again', async ($, on) => {
  const row = { ...gateRow('F2', 'src/__a__.ts', 'deferred'), finding: 'GENERAL-1 src/__a__.ts:1 `retry` path untested', reason: 'covered by #31' }
  const summary = lines(
    `- #11 \`${BOTTOM}\` https://github.com/team/app/pull/11`,
    '  - Holds: T1 Writer',
    '  - Deferred: F2 GENERAL-1 `src/__a__.ts:1` `retry` path untested (covered by #31)',
    `- #12 \`${UPPER}\` https://github.com/team/app/pull/12`,
    '  - Holds: T2 Button',
  )
  const git = world()
  const trace = await finishing($, on, git, bothBranches(), { gates: passed({ rows: [row] }) })
  const reply = await work($, 'handoff')

  expect(reply).toContain(`\n\n${summary}\n\n`)
  expect(registered(trace)[0]).toMatchObject({ handoff: summary, handedOffAt: new Date(1_000).toISOString(), stacks: [{ branches: [{ pull: 11 }, { pull: 12 }] }] })
  expect(await stageNow(git, trace)).toBe('review')
  expect(await work($, 'handoff', { slug: SLUG })).toContain('is handed off')
})

test('the summary is one notification the person puts away with Seen, and the agent is told nothing', async ($, on) => {
  let kept: unknown = null

  on('state.set', { key: 'seen' }, (_, e, next) => {
    kept = e.value

    return next(e)
  })

  const trace = await finishing($, on, world())

  await work($, 'handoff')

  const ui = await openInbox($)

  expect(await shownText(ui)).toContain('NOTIFICATIONS · 1')
  expect(await shownText(ui)).toContain('Holds: T2 Button')
  expect(await titles(ui)).toEqual([`Ready for your review: ${SLUG}`])
  expect(await ui.find({ type: 'Button', text: /Let the agent decide/ })).toBeUndefined()

  await ui.press({ key: `seen-${slug(`h:plan:${SLUG}:${new Date(1_000).toISOString()}`)}` })
  await ui.unmount()

  const again = await openInbox($)

  expect(await titles(again)).toEqual([])
  expect(kept).toEqual({ version: 1, keys: [`h:plan:${SLUG}:${new Date(1_000).toISOString()}`] })
  expect(trace.prompts).toEqual([])
  await again.unmount()
})

test('a plan is not handed off while a pull request is red, and each one that is gets its reason', async ($, on) => {
  const git = world()

  git.pulls[BOTTOM] = { number: 11, state: 'OPEN', commit: CORE, checks: ['FAILURE'], bots: 2 }
  git.pulls[UPPER] = { number: 12, state: 'OPEN', commit: UI, checks: ['PENDING'], mergeable: 'CONFLICTING' }

  const trace = await finishing($, on, git)
  const reply = await work($, 'handoff')

  expect(reply).toContain(`${BOTTOM} (CI of #11 failed, #11 has 2 open bot threads)`)
  expect(reply).toContain(`${UPPER} (CI of #12 still runs, #12 conflicts with its base)`)
  expect(registered(trace)[0]?.handedOffAt).toBeNull()
})

test('a green branch is left out of the refusal, and one whose worktree is ahead of its pull request is named', async ($, on) => {
  const git = world()

  git.heads[UPPER] = LATER

  const trace = await finishing($, on, git)
  const reply = await work($, 'handoff')

  expect(reply).toContain(`${UPPER} (its worktree is at cccccccc and #12 at bbbbbbbb; push or pull first)`)
  expect(reply).not.toContain(BOTTOM)
  expect(registered(trace)[0]?.handedOffAt).toBeNull()
})

test('a branch without a pull request, or with one closed unmerged, is not handed off', async ($, on) => {
  const git = world()

  git.pulls = { [BOTTOM]: { number: 11, state: 'CLOSED', commit: CORE } }
  await finishing($, on, git)

  const reply = await work($, 'handoff')

  expect(reply).toContain(`${BOTTOM} (#11 was closed without merging)`)
  expect(reply).toContain(`${UPPER} (it has no pull request)`)
})

test('no CI and a conflict the forge does not tell are no reason to wait, and the summary says so', async ($, on) => {
  const git = world()

  git.pulls[BOTTOM] = { number: 11, state: 'OPEN', commit: CORE, mergeable: 'UNKNOWN' }
  await finishing($, on, git)

  const reply = await work($, 'handoff')

  expect(reply).toContain('It has no CI.')
  expect(reply).toContain('The forge does not say whether it conflicts with its base.')
})

test('a forge that does not answer refuses a handoff and a cleanup, and changes nothing', async ($, on) => {
  const git = world({ failing: { 'gh pr list': 'connect timed out' } })
  const trace = await finishing($, on, git)
  const before = left(trace)

  expect(await work($, 'handoff')).toContain('could not be read: gh pr: connect timed out')
  expect(await work($, 'cleanup')).toContain('could not be read: gh pr: connect timed out')
  expect(registered(trace)).toEqual([bothBranches()])
  expect(git.deleted).toEqual([])
  expect(left(trace)).toEqual(before)
})

test('small work is handed off and cleaned up the same way', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git, act(), { gates: [gate(FOLDER, BOTTOM, 'pass', { head: CORE })] })

  expect(await work($, 'handoff')).toContain('Holds: Escape quotes')
  expect(registered(trace)[0]).toMatchObject({ handedOffAt: new Date(1_000).toISOString(), branch: { pull: 11 } })

  merge(git, BOTTOM)

  expect(await work($, 'cleanup', { branch: BOTTOM })).toContain('is cleaned up')
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `branch ${BOTTOM}`])
  expect(registered(trace)).toEqual([])
})

test('once all is merged, the worktrees, branches, records, draft, approved text and entry go', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)
  expect(approvals(trace)).toHaveLength(1)
  expect(await work($, 'cleanup')).toContain(`${SLUG} is cleaned up`)
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `branch ${BOTTOM}`, `worktree ${UPPER_FOLDER}`, `branch ${UPPER}`])
  expect(git.trees.map(tree => tree.path)).toEqual([ROOT])
  expect(Object.keys(git.heads)).toEqual(['main'])
  expect(left(trace)).toEqual([])
  expect(approvals(trace)).toEqual([])
  expect(registered(trace)).toEqual([])
  expect(trace.calls.filter(line => line.includes('--force') || line.includes('branch -D'))).toEqual([])
})

test('a stack of which only the lower pull request is merged loses nothing', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)
  const before = left(trace)

  merge(git, BOTTOM)

  expect(await work($, 'cleanup')).toContain(`${UPPER} (#12 is open)`)
  expect(git.deleted).toEqual([])
  expect(left(trace)).toEqual(before)
  expect(registered(trace)).toEqual([bothBranches()])
})

test('a worktree with changes or untracked files stays and is listed with the entry, and the other branch goes', async ($, on) => {
  const git = world()

  git.trees = git.trees.map(tree => (tree.branch === UPPER ? { ...tree, dirty: ['?? notes.txt', ' M a.ts'] } : tree))

  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)

  const reply = await work($, 'cleanup')

  expect(reply).toContain(`Gone: ${BOTTOM}.`)
  expect(reply).toContain(`- ${UPPER}: its worktree ${UPPER_FOLDER} has 2 uncommitted or untracked file(s), such as notes.txt`)
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `branch ${BOTTOM}`])
  expect(registered(trace)[0]).toMatchObject({ stacks: [{ branches: [{ merged: CORE }, { name: UPPER, worktree: UPPER_FOLDER }] }] })
  expect(approvals(trace)).toHaveLength(1)
  expect(trace.files.has(DRAFT)).toBe(true)
})

test('a branch that got a commit after its merge stays with its worktree', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)
  git.heads[UPPER] = LATER
  git.unmerged = [LATER]

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: it has 1 local commit(s) that are in no merged pull request, such as cccccccc`)
  expect(git.heads[UPPER]).toBe(LATER)
  expect(git.trees.map(tree => tree.path)).toContain(UPPER_FOLDER)
  expect(registered(trace)).toHaveLength(1)
})

test('a commit made while the worktree is removed keeps its branch', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)
  git.beforeRemoval = () => {
    git.heads[BOTTOM] = LATER
  }

  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: git update-ref: error: cannot lock ref`)
  expect(git.heads[BOTTOM]).toBe(LATER)
  expect(registered(trace)).toHaveLength(1)
})

test('a branch checked out anew elsewhere while its worktree is removed keeps its ref', async ($, on) => {
  const git = world()

  await finishing($, on, git)
  merge(git, BOTTOM, UPPER)
  git.beforeRemoval = () => {
    git.trees.push({ path: '/elsewhere', branch: BOTTOM })
  }

  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: it is checked out in /elsewhere`)
  expect(git.heads[BOTTOM]).toBe(CORE)
})

test('a cleanup that stopped halfway records the merge first, and the next call finishes it', async ($, on) => {
  const git = world({ failing: { 'git update-ref': 'disk full' } })
  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)

  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: git update-ref: disk full`)
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `worktree ${UPPER_FOLDER}`])
  expect(registered(trace)[0]).toMatchObject({ stacks: [{ branches: [{ merged: CORE, pull: 11 }, { merged: UI, pull: 12 }] }] })

  git.failing = { 'gh pr list': 'connect timed out' }

  expect(await work($, 'cleanup')).toContain('is cleaned up')
  expect(Object.keys(git.heads)).toEqual(['main'])
  expect(left(trace)).toEqual([])
  expect(registered(trace)).toEqual([])
})

test('records that cannot be removed keep the entry, and the next call removes them', async ($, on) => {
  const git = world()
  const stuck = `${ROOT}/.tasks/feat+export-core/review.json`
  const unremovable = [stuck]
  const trace = await finishing($, on, git, bothBranches(), { unremovable })

  merge(git, BOTTOM, UPPER)

  expect(await work($, 'cleanup')).toContain(`remove ${stuck} failed: EACCES`)
  expect(registered(trace)).toHaveLength(1)

  unremovable.length = 0

  expect(await work($, 'cleanup')).toContain('is cleaned up')
  expect(registered(trace)).toEqual([])
})

test('a link in the records is removed and never followed, and a records folder that is a link stays', async ($, on) => {
  const git = world()
  const links = { [`${ROOT}/.tasks/feat+export-core/out`]: '/elsewhere', [`${ROOT}/.tasks/feat+export-ui`]: '/elsewhere' }
  const trace = await finishing($, on, git, bothBranches(), { links, dirs: { '/elsewhere': [] }, files: { '/elsewhere/keep.txt': 'x' } })

  merge(git, BOTTOM, UPPER)

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: ${ROOT}/.tasks/feat+export-ui is not the project's own: a link leads it elsewhere`)
  expect(Object.keys(links)).toEqual([`${ROOT}/.tasks/feat+export-ui`])
  expect(trace.files.has('/elsewhere/keep.txt')).toBe(true)
})

test('a worktree whose folder someone deleted is cleared, and one they removed with git is passed over', async ($, on) => {
  const git = world()

  git.trees = git.trees.filter(tree => tree.path !== UPPER_FOLDER).map(tree => (tree.path === FOLDER ? { ...tree, isGone: true } : tree))

  const trace = await finishing($, on, git, bothBranches(), { gates: [] })

  merge(git, BOTTOM, UPPER)

  expect(await work($, 'cleanup')).toContain('is cleaned up')
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `branch ${BOTTOM}`, `branch ${UPPER}`])
  expect(registered(trace)).toEqual([])
})

test('a worktree that is locked, switched, or checked out elsewhere stays', async ($, on) => {
  const git = world()
  const trees = git.trees

  await finishing($, on, git)
  merge(git, BOTTOM, UPPER)

  git.trees = trees.map(tree => (tree.path === ROOT ? tree : { ...tree, isLocked: true }))
  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: its worktree ${FOLDER} is locked`)

  git.trees = trees.map(tree => (tree.path === FOLDER ? { ...tree, branch: null } : { ...tree, isLocked: true }))
  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: its worktree ${FOLDER} has no branch checked out instead`)

  git.trees = [{ path: ROOT, branch: BOTTOM }, ...trees.slice(1).map(tree => ({ ...tree, isLocked: true, branch: tree.branch === BOTTOM ? null : tree.branch }))]
  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: it is checked out in the main worktree ${ROOT}`)

  git.trees = [...trees.filter(tree => tree.path !== FOLDER).map(tree => (tree.path === ROOT ? tree : { ...tree, isLocked: true })), { path: '/elsewhere', branch: BOTTOM }]
  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: it is checked out in /elsewhere, which is not the worktree registered for it`)
  expect(git.deleted).toEqual([])
})

test('a protected branch is never removed, whatever the registry says', async ($, on) => {
  const git = world()

  git.pulls.main = { number: 9, state: 'MERGED', commit: git.heads.main ?? '' }
  await finishing($, on, git, act({ branch: { name: 'main', tasks: [], worktree: ROOT, pull: 9 } }), { gates: [] })

  expect(await work($, 'cleanup', { branch: 'main' })).toContain('- main: it is a protected branch')
  expect(git.deleted).toEqual([])
})

test('git failing to list the worktrees or to read a branch leaves everything in place', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  merge(git, BOTTOM, UPPER)
  git.failing = { 'git rev-parse --verify --quiet refs/heads/feat': 'bad object' }

  expect(await work($, 'cleanup')).toContain(`git could not read the branch ${BOTTOM}: bad object`)

  git.failing = { 'git worktree list': 'not a repository' }

  expect(await work($, 'cleanup')).toMatch(/not a repository|not in a git repository/)
  expect(git.deleted).toEqual([])
  expect(registered(trace)).toHaveLength(1)
})

test('a worktree this session or one of its agents is in stays', async ($, on) => {
  const git = world()

  await finishing($, on, git, bothBranches(), { cwd: FOLDER })
  merge(git, BOTTOM, UPPER)
  await spawnImplementer($, 'Build T2 of the plan', 'Button', UPPER_FOLDER)

  const reply = await work($, 'cleanup')

  expect(reply).toContain(`- ${BOTTOM}: this session is in its worktree ${FOLDER}; leave it first`)
  expect(reply).toContain(`- ${UPPER}: an agent still works in ${UPPER_FOLDER}`)
  expect(git.deleted).toEqual([])
})

test('a worktree a reviewer still works in stays', async ($, on) => {
  const git = world()

  await finishing($, on, git)
  merge(git, BOTTOM, UPPER)
  await spawnReviewer($, 'rules:reviewer', `**Worktree:** ${UPPER_FOLDER}\nReview the branch against GENERAL-1.`)

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: an agent still works in ${UPPER_FOLDER}`)
  expect(git.trees.map(tree => tree.path)).toEqual([ROOT, UPPER_FOLDER])
})

test('a merged pull request the forge no longer lists is found by the number the handoff kept', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  await work($, 'handoff')
  merge(git, BOTTOM, UPPER)
  git.pulls = Object.fromEntries(Object.entries(git.pulls).map(([branch, pull]) => [branch, { ...pull, isUnlisted: true }]))

  expect(await work($, 'cleanup')).toContain('is cleaned up')
  expect(registered(trace)).toEqual([])
})

test('a plan that is not approved has nothing to hand off or clean up', async ($, on) => {
  const git = world()

  await finishing($, on, git, bothBranches({ approved: null, stacks: [] }))

  for (const action of ['handoff', 'cleanup']) expect(await work($, action)).toContain('is not approved yet')

  expect(git.deleted).toEqual([])
})

test('a subagent and another session are refused', async ($, on) => {
  const git = world()

  await finishing($, on, git, bothBranches({ session: 's2' }))
  merge(git, BOTTOM, UPPER)

  for (const action of ['handoff', 'cleanup', 'give-up']) {
    expect(await work($, action, { slug: SLUG })).toContain('belongs to another session')
    expect(await work($, action, { slug: SLUG, agentId: 'a1' })).toContain('a subagent works in the worktree it was given')
  }

  expect(git.deleted).toEqual([])
})
