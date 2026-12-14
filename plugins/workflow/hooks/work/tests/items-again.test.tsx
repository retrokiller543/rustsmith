import { expect, test } from 'claude-code/testing'

import type { PlanItem } from '../items/model'
import { withBranch } from '../items/model'
import { itemsKey } from '../items/registry'
import { act, bothBranches, CORE, finishing, LATER, left, merge, UI, world } from './finish-kit'
import { stateHolds } from './inbox-cards-kit'
import { ROOT } from './fixtures'
import { BOTTOM, FOLDER, planItem, registered, SLUG, UPPER, work } from './items-kit'
import { gate, UPPER_FOLDER } from './registered-kit'

/** An older merged pull request with the name of the upper branch. */
const OLD = { number: 3, state: 'MERGED', commit: LATER } as const

/** What a call says of the upper branch while no worktree of it is registered. */
const UNREGISTERED = `${UPPER} (it has no registered worktree, so #3, a merged pull request of the same name, may be older work; action branch registers one, also for a branch made by hand)`

/** A plan whose bottom branch is merged and whose upper branch was never registered, beside an older merged pull request of that name and, when one is given, the commit of a local branch left from it. */
function unmade(leftover?: string) {
  const git = world()

  merge(git, BOTTOM)
  git.pulls[UPPER] = OLD
  git.trees = git.trees.filter(tree => tree.branch !== UPPER)
  delete git.heads[UPPER]

  if (leftover !== undefined) git.heads[UPPER] = leftover

  return git
}

for (const [what, leftover] of [['no local branch', undefined], ['an old local branch', OLD.commit]] as const) {
  test(`a branch that was never registered, with ${what} of its name, is neither handed off nor cleaned up on an old merged pull request`, async ($, on) => {
    const git = unmade(leftover)
    const trace = await finishing($, on, git, planItem())
    const before = left(trace)

    expect(await work($, 'handoff')).toContain(UNREGISTERED)
    expect(await work($, 'cleanup')).toContain(UNREGISTERED)
    expect(git.deleted).toEqual([])
    expect(left(trace)).toEqual(before)
    expect(registered(trace)).toEqual([planItem()])
  })
}

test('a branch that was made and holds only the commits of the one below is not cleaned up on an old merged pull request of its name, unless its number is the one kept', async ($, on) => {
  const git = world({ unmerged: [CORE] })
  const trace = await finishing($, on, git)

  merge(git, BOTTOM)
  git.heads[UPPER] = CORE
  git.pulls[UPPER] = OLD

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: #3, a merged pull request of its name, does not have its last commit aaaaaaaa, so that one may be older work and this branch not merged`)
  expect(git.deleted).toEqual([`worktree ${FOLDER}`, `branch ${BOTTOM}`])
  expect(registered(trace)).toMatchObject([{ stacks: [{ branches: [{ merged: CORE }, { pull: null, worktree: UPPER_FOLDER }] }] }])

  const [held] = registered(trace)

  trace.store.set(itemsKey(ROOT), { version: 1, items: [withBranch(held ?? bothBranches(), UPPER, { pull: OLD.number })] })
  expect(await work($, 'cleanup')).toContain('is cleaned up')
})

test('a branch made here whose worktree and ref are gone is cleaned up by the number kept for it', async ($, on) => {
  const git = unmade()
  const kept = (plan: PlanItem) => ({ ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => ({ ...branch, pull: branch.name === UPPER ? 3 : 11 })) })) })
  const trace = await finishing($, on, git, kept(planItem()))

  expect(await work($, 'cleanup')).toContain('is cleaned up')
  expect(registered(trace)).toEqual([])
})

test('a branch started again after a cleanup that stopped halfway is new work: its old merge, pull request and handoff are forgotten', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git, act(), { gates: [gate(FOLDER, BOTTOM, 'pass', { head: CORE })] })

  await work($, 'handoff')
  merge(git, BOTTOM)
  git.failing = { 'git update-ref': 'disk full' }
  expect(await work($, 'cleanup')).toContain(`- ${BOTTOM}: git update-ref: disk full`)
  expect(registered(trace)[0]).toMatchObject({ branch: { merged: CORE, pull: 11 } })

  git.failing = {}
  await work($, 'start', { goal: 'Follow up', branch: BOTTOM, base: 'main' })
  expect(registered(trace)).toEqual([act({ goal: 'Follow up' })])

  git.heads[BOTTOM] = LATER
  git.pulls[BOTTOM] = { number: 13, state: 'MERGED', commit: LATER }

  expect(await work($, 'handoff')).toContain(`#13 \`${BOTTOM}\` (merged)`)
  expect(await work($, 'cleanup')).toContain('is cleaned up')
})

test('a branch of a plan whose worktree is made or found again forgets its old merge and pull request', async ($, on) => {
  const plan = bothBranches()
  const held = { ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => (branch.name === UPPER ? { ...branch, pull: 12, merged: UI } : branch)) })) }
  const trace = await finishing($, on, world(), held)

  expect(await work($, 'branch', { branch: UPPER })).toContain(`${UPPER} is checked out in ${UPPER_FOLDER}`)
  expect(registered(trace)).toEqual([plan])
})

test('a call that names no work is refused when the session holds several, naming each, and goes through once one is named', async ($, on) => {
  const small = act({ branch: { name: 'fix/quotes', tasks: [], worktree: '/quotes', pull: null } })
  const trace = await finishing($, on, world(), bothBranches(), { store: { [itemsKey(ROOT)]: { version: 1, items: [bothBranches(), small] } } })

  for (const action of ['handoff', 'cleanup', 'give-up']) expect(await work($, action)).toContain(`pass the one you mean: slug ${SLUG}, or branch fix/quotes (Escape quotes)`)

  expect(registered(trace)).toEqual([bothBranches(), small])
  expect(await work($, 'handoff', { slug: SLUG })).toContain(`${SLUG} is handed off`)
  expect(await work($, 'give-up', { branch: 'fix/quotes' })).toContain('Only the person can allow this')
})

test('starting the older of two works again attaches that one, and starting the newer one sets the scope back to auto', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const newer = act({ goal: 'Newer', branch: { name: UPPER, tasks: [], worktree: UPPER_FOLDER, pull: null } })

  await finishing($, on, world(), act(), { store: { [itemsKey(ROOT)]: { version: 1, items: [act(), newer] } } })
  expect(await work($, 'start', { goal: 'Escape quotes again', branch: BOTTOM, base: 'main' })).toContain('Escape quotes again')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: `act:${BOTTOM}` })
  expect(await work($, 'start', { goal: 'Newer again', branch: UPPER, base: 'main' })).toContain('Newer again')
  expect(scope.kept).toEqual({ kind: 'auto' })
})

test('drafting the older of two plans again attaches that one', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const older = planItem({ approved: null, stacks: [] })
  const newer = planItem({ slug: '2026-12-13-newer', draft: `${ROOT}/.tasks/drafts/2026-12-13-newer/plan.md`, approved: null, stacks: [], handedOffAt: '2026-12-01T00:00:00.000Z' })

  await finishing($, on, world(), older, { store: { [itemsKey(ROOT)]: { version: 1, items: [older, newer] } } })
  expect(await work($, 'draft', { slug: SLUG })).toContain('Registered')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: `plan:${SLUG}` })
})
