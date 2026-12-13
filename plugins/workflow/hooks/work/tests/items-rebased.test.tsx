import { expect, test } from 'claude-code/testing'

import { answers, CORE, finishing, LATER, left, merge, stageNow, TICKED, UI, world, type World } from './finish-kit'
import { ROOT, type TestEngine, type TestOn } from './fixtures'
import { answer, begin, BOTTOM, COPY, FOLDER, registered, show, UPPER, work } from './items-kit'
import { UPPER_COPY, UPPER_FOLDER } from './registered-kit'

/** Merges the upper pull request after the forge rebased it, as GitHub does once the one below is merged: its last commit is one the local branch does not have. */
function mergeRebased(git: World) {
  git.pulls[UPPER] = { number: 12, state: 'OPEN', commit: LATER, checks: ['SUCCESS'] }
  merge(git, UPPER)
}

/** Walks a plan of two branches from plan to merged and cleans it up, with `last` merging the upper pull request; what the cleanup answered. */
async function walk($: TestEngine, on: TestOn, last: (git: World) => void): Promise<string> {
  const git = world({ pulls: {} })

  git.trees = git.trees.slice(0, 1)
  git.heads = { main: git.heads.main ?? '' }

  const trace = await begin($, on, { engineRepo: null, isWholeFs: true, dirs: { [ROOT]: [] }, commandsIn: {}, respond: answers(git) })

  await show($)
  expect(await stageNow(git, trace)).toBe('plan')

  await answer($, 0)
  await work($, 'approve')
  await work($, 'branch', { branch: UPPER })
  expect(git.trees.map(tree => tree.path)).toEqual([ROOT, FOLDER, UPPER_FOLDER])
  expect(await stageNow(git, trace)).toBe('build')

  trace.files.set(COPY, TICKED)
  trace.files.set(UPPER_COPY, TICKED)
  expect(await stageNow(git, trace)).toBe('ship')

  git.heads = { ...git.heads, [BOTTOM]: CORE, [UPPER]: UI }
  git.pulls = world().pulls
  expect(await stageNow(git, trace)).toBe('green')

  expect(await work($, 'handoff')).toContain('is handed off')
  expect(await stageNow(git, trace)).toBe('review')

  merge(git, BOTTOM)
  expect(await stageNow(git, trace)).toBe('review')

  last(git)
  expect(await stageNow(git, trace)).toBe('merged')

  const reply = await work($, 'cleanup')

  expect(reply).toContain('is cleaned up')
  expect(git.trees.map(tree => tree.path)).toEqual([ROOT])
  expect(registered(trace)).toEqual([])
  expect(left(trace)).toEqual([])

  return reply
}

test('a plan of two branches walks from plan to merged and is cleaned up', async ($, on) => {
  expect(await walk($, on, git => merge(git, UPPER))).not.toContain('its local commit')
})

test('a plan whose upper branch was rebased by the forge walks the same way, and the reply names the commit it had here', async ($, on) => {
  expect(await walk($, on, mergeRebased)).toContain(`${UPPER} (its local commit was ${UI})`)
})

test('merged pull requests that cannot be fetched keep a rebased branch, with the reason', async ($, on) => {
  const git = world({ failing: { 'git fetch': 'no route to host' } })
  const trace = await finishing($, on, git)

  merge(git, BOTTOM)
  mergeRebased(git)

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: git fetch: no route to host`)
  expect(git.heads[UPPER]).toBe(UI)
  expect(git.trees.map(tree => tree.path)).toEqual([ROOT, UPPER_FOLDER])
  expect(registered(trace)).toHaveLength(1)
})

test('a rebased branch is deleted only at the local commit that was compared, and one left by a failure is named with it', async ($, on) => {
  const git = world()
  const late = 'f'.repeat(40)

  await finishing($, on, git)
  merge(git, BOTTOM)
  mergeRebased(git)
  git.failing = { 'git update-ref': 'disk full' }

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: git update-ref: disk full (its local commit was ${UI})`)

  git.failing = {}
  git.heads[UPPER] = late
  git.unmerged = [late]

  expect(await work($, 'cleanup')).toContain(`- ${UPPER}: it has 1 local commit(s) that are in no merged pull request, such as ffffffff`)
  expect(git.heads[UPPER]).toBe(late)
})

test('a merged pull request with the number the handoff kept needs no match with the worktree, and one with another number does', async ($, on) => {
  const git = world()
  const trace = await finishing($, on, git)

  await work($, 'handoff')
  merge(git, BOTTOM)
  mergeRebased(git)

  expect(await stageNow(git, trace)).toBe('merged')
  expect(await work($, 'handoff')).toContain(`#12 \`${UPPER}\` (merged)`)

  git.pulls[UPPER] = { number: 9, state: 'MERGED', commit: LATER }

  expect(await stageNow(git, trace)).toBe('ship')
  expect(await work($, 'handoff')).toContain(`${UPPER} (its worktree is at bbbbbbbb and #9 at cccccccc; push or pull first)`)
})
