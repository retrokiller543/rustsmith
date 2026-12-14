import { expect, test } from 'claude-code/testing'

import { act, beside, consent, finishing, merge, sessionFile, world } from './finish-kit'
import { stateHolds } from './inbox-cards-kit'
import { ROOT } from './fixtures'
import { BOTTOM, SLUG, work } from './items-kit'
import { laterListed } from './later-repo-kit'
import { runWork } from './session-kit'

const NEW_WORK = [
  ['start', { goal: 'Mine', branch: 'fix/mine', base: 'main' }, 'Mine', 'act:fix/mine', 'new work'],
  ['draft', { slug: '2026-12-14-mine' }, 'Registered', 'plan:2026-12-14-mine', 'new plan'],
] as const

for (const [call, args, answer, id, what] of NEW_WORK) {
  test(`${call} in the repository listed first leaves the scope on the ${what} when unmerged work of the session is in one listed later`, async ($, on) => {
    const scope = stateHolds(on, 'scope', { kind: 'none' })
    const later = laterListed()

    await finishing($, on, later.git, act(), { files: later.files, ...later.extra })
    expect(await work($, call, args)).toContain(answer)
    expect(scope.kept).toEqual({ kind: 'item', repo: ROOT, id })
  })
}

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
