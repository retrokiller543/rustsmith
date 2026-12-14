import { expect, test } from 'claude-code/testing'

import { act, beside, consent, finishing, merge, sessionFile, world } from './finish-kit'
import { stateHolds } from './inbox-cards-kit'
import { ROOT } from './fixtures'
import { BOTTOM, SLUG, work } from './items-kit'
import { laterListed } from './later-repo-kit'
import { runWork } from './session-kit'

test('start in the repository listed first leaves the scope on the new work when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const later = laterListed()

  await finishing($, on, later.git, act(), { files: later.files, ...later.extra })
  expect(await work($, 'start', { goal: 'Mine', branch: 'fix/mine', base: 'main' })).toContain('Mine')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: 'act:fix/mine' })
})

test('draft in the repository listed first leaves the scope on the new plan when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const later = laterListed()

  await finishing($, on, later.git, act(), { files: later.files, ...later.extra })
  expect(await work($, 'draft', { slug: '2026-12-14-mine' })).toContain('Registered')
  expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id: 'plan:2026-12-14-mine' })
})

test('a take-over in the repository listed first leaves the scope on the work taken when unmerged work of the session is in one listed later', async ($, on) => {
  const scope = stateHolds(on, 'scope', { kind: 'none' })
  const later = laterListed()

  await beside($, on, { ...sessionFile('s1', 10), ...later.files }, undefined, later.git, later.extra)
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
