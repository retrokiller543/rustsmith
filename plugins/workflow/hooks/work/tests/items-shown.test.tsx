import { expect, test } from 'claude-code/testing'

import { itemsKey } from '../items/registry'
import { act, beside, consent, finishing, merge, sessionFile, world, type World } from './finish-kit'
import { stateHolds } from './inbox-cards-kit'
import { REQUEST, ROOT } from './fixtures'
import { BOTTOM, SLUG, work } from './items-kit'
import { runWork } from './session-kit'

const OTHER_REPO = '/work/other'
const OTHER_BRANCH = 'feat/other'
const OTHER_TREE = `${OTHER_REPO}/worktrees/feat+other`
const THEIRS = act({ goal: 'Other repository', branch: { name: OTHER_BRANCH, tasks: [], worktree: OTHER_TREE, pull: null } })

/** The repository that is listed after the session's own, which holds an unmerged branch of its own. */
function otherRepo(): World {
  return world({
    heads: { main: 'e'.repeat(40), [OTHER_BRANCH]: 'f'.repeat(40) },
    trees: [
      { path: OTHER_REPO, branch: 'main' },
      { path: OTHER_TREE, branch: OTHER_BRANCH },
    ],
    pulls: {},
  })
}

/** What lists the later repository after the session's own: a pull request the session watches is in its worktree. */
const LATER_LISTED = {
  files: { [REQUEST]: JSON.stringify({ number: 1, branch: OTHER_BRANCH, worktree: OTHER_TREE, handledThrough: 0, pending: [] }) },
  dirs: { [OTHER_REPO]: [], [OTHER_TREE]: [] },
  store: { [itemsKey(OTHER_REPO)]: { version: 1 as const, items: [THEIRS] } },
}

test('start in the repository listed first leaves the scope on the new work when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await finishing($, on, world({ others: { [OTHER_REPO]: otherRepo() } }), act(), LATER_LISTED)
  expect(await work($, 'start', { goal: 'Mine', branch: 'fix/mine', base: 'main' })).toContain('Mine')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: 'act:fix/mine' })
})

test('draft in the repository listed first leaves the scope on the new plan when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await finishing($, on, world({ others: { [OTHER_REPO]: otherRepo() } }), act(), LATER_LISTED)
  expect(await work($, 'draft', { slug: '2026-12-14-mine' })).toContain('Registered')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: 'plan:2026-12-14-mine' })
})

test('a take-over in the repository listed first leaves the scope on the work taken when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })

  await beside($, on, { ...sessionFile('s1', 10), ...LATER_LISTED.files }, undefined, world({ others: { [OTHER_REPO]: otherRepo() } }), { dirs: LATER_LISTED.dirs, store: LATER_LISTED.store })
  await work($, 'take-over', { slug: SLUG })
  await consent($, 'take-over')
  expect(await work($, 'take-over', { slug: SLUG })).toContain(`${SLUG} is this session's now`)
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: `plan:${SLUG}` })
})

test('start again on a branch whose pull request is merged and whose checkout is at the merged commit attaches that work, which auto does not show', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const git = world()

  merge(git, BOTTOM)
  await finishing($, on, git, act())
  await runWork($, '')
  expect(await work($, 'start', { goal: 'Again', branch: BOTTOM, base: 'main' })).toContain('Again')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: `act:${BOTTOM}` })
})
