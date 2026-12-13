import { expect, test } from 'claude-code/testing'

import { withBranch } from '../items/model'
import { bareBranch, BOTTOM, FOLDER, MERGED, planOf, SLUG, UPPER } from './items-kit'
import { NO_FORGE, REQUEST, ROOT } from './fixtures'
import { DOCS, REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { keysOf, openTab, texts } from './session-kit'
import { BUILT_ACT, drawnAt, forgeOf, mergedPlan, pull, READ_THREADS, startWork, watching } from './work-tab-kit'

test('a forge that was not read leaves the pull request of a branch unknown, and a branch with no worktree says so', async ($, on) => {
  const unreadable = { ...NO_FORGE, 'git remote get-url origin': { stdout: 'git@code.example.org:acme/app.git\n' } }

  await startWork($, on, [BUILT_ACT, registeredPlan(UPPER_FOLDER)], [], { commands: unreadable })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['PR ?', 'no worktree', 'code.example.org: no gh or tea login for this host']))
  expect(drawn).not.toContain('no PR')
})

test('a repository without an origin has no pull requests, which the tab says and does not question', async ($, on) => {
  await startWork($, on, [BUILT_ACT, registeredPlan(UPPER_FOLDER)], [], { commands: NO_FORGE })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['no PR', 'no worktree', 'no origin remote']))
  expect(drawn).not.toContain('PR ?')
})

test('merged neighbours fold to one line that unfolds, and a branch of another stack stands alone', async ($, on) => {
  await startWork($, on, [mergedPlan({ bottom: FOLDER, upper: UPPER_FOLDER })])

  const ui = await openTab($, 'work', 60)

  await ui.press({ key: `toggle-item-plan:${SLUG}` })
  expect(await texts(ui)).toEqual(expect.arrayContaining(['└─ ▸ 2 branches', 'merged', `└─ ${DOCS}`]))
  expect(await texts(ui)).not.toContain(`├─ ${BOTTOM}`)
  await ui.press({ key: `fold-item-plan:${SLUG}-stack-Stack 1-run-item-plan:${SLUG}:${BOTTOM}` })
  expect(await texts(ui)).toEqual(expect.arrayContaining([`   ├─ ${BOTTOM}`, `   └─ ${UPPER}`]))
  await ui.unmount()
})

test('a branch whose pull request merged but whose worktree holds changes stays a line of its own', async ($, on) => {
  const head = (branch: string) => ({ 'git symbolic-ref HEAD': { stdout: `refs/heads/${branch}\n` }, 'git status --porcelain': { stdout: ' M a.ts\n M b.ts\n' } })
  const pulled = withBranch(withBranch(registeredPlan(UPPER_FOLDER), BOTTOM, { pull: 12 }), UPPER, { pull: 13 })
  const pulls = [pull({ state: 'MERGED' }), pull({ number: 13, branch: UPPER, state: 'MERGED' })]

  await startWork($, on, [pulled], pulls, { commandsIn: { [FOLDER]: head(BOTTOM), [UPPER_FOLDER]: head(UPPER) } })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining([`├─ #12 ${BOTTOM}`, `└─ #13 ${UPPER}`, 'merged', '2 changed']))
  expect(drawn.some(text => text.includes('2 PRs'))).toBe(false)
})

test('green neighbours with every fact read and nothing open fold', async ($, on) => {
  const pulls = [pull(), pull({ number: 13, branch: UPPER })]
  const commands = { ...forgeOf(pulls), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const read = await drawnAt($, 60)

  expect(read).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'CI ✓']))
  expect(read).not.toContain(`├─ #12 ${BOTTOM}`)
  expect(read).not.toContain('threads ?')
})

test('a run of merged and green branches says only what is known of each', async ($, on) => {
  const mixed = withBranch(registeredPlan(UPPER_FOLDER), BOTTOM, { merged: MERGED })
  const commands = { ...forgeOf([pull({ state: 'MERGED' }), pull({ number: 13, branch: UPPER })]), ...READ_THREADS }

  await startWork($, on, [mixed], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const drawn = await drawnAt($, 60)

  expect(drawn).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', '1 merged', '1 CI ✓']))
  expect(drawn).not.toContain('CI ✓')
})

test('green neighbours whose threads nobody read are lines of their own', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [pull(), pull({ number: 13, branch: UPPER })], {}, { upper: tick(REGISTERED, 'T2') })

  const unread = await drawnAt($, 60)

  expect(unread).toEqual(expect.arrayContaining([`├─ #12 ${BOTTOM}`, `└─ #13 ${UPPER}`, 'threads ?']))
  expect(unread.some(text => text.includes('#12–#13'))).toBe(false)
})

test('green neighbours without CI fold and say green', async ($, on) => {
  const commands = { ...forgeOf([pull({ checks: [] }), pull({ number: 13, branch: UPPER, checks: [] })]), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const none = await drawnAt($, 60)

  expect(none).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'green']))
  expect(none).not.toContain('CI ✓')
  expect(none).not.toContain(`├─ #12 ${BOTTOM}`)
})

test('a run of green neighbours says CI passed only when it did on every one of them', async ($, on) => {
  const commands = { ...forgeOf([pull(), pull({ number: 13, branch: UPPER, checks: [] })]), ...READ_THREADS }

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [], { commands, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })

  const some = await drawnAt($, 60)

  expect(some).toEqual(expect.arrayContaining(['└─ ▸ #12–#13 · 2 PRs', 'green']))
  expect(some).not.toContain('CI ✓')
})

test('two plans whose slug and branch names join the same way get keys of their own', async ($, on) => {
  const named = (slug: string, branch: string) => ({ ...planOf(slug, [bareBranch(branch)]), draft: `${ROOT}/.tasks/drafts/${slug}/plan.md` })

  await startWork($, on, [named('export', 'v2-core'), named('export-v2', 'core')])

  const ui = await openTab($, 'work', 60)

  await ui.press({ key: 'toggle-item-plan:export' })

  const keys = await keysOf(ui)

  expect(await texts(ui)).toEqual(expect.arrayContaining(['└─ v2-core', '└─ core']))
  expect(new Set(keys).size).toBe(keys.length)
  await ui.unmount()
})

test('the stacks of a plan are headed in order, each before its own branches', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  const drawn = await drawnAt($, 60)
  const at = (text: string) => drawn.findIndex(drawnText => drawnText.includes(text))
  const places = ['Stack 1 · on main', BOTTOM, UPPER, 'Stack 2 · on main', DOCS].map(at)

  expect(places.every(place => place >= 0)).toBe(true)
  expect(places).toEqual([...places].sort((a, b) => a - b))
})
