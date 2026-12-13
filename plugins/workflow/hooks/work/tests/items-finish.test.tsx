import { expect, test } from 'claude-code/testing'

import { act, bothBranches, CORE, finishing, LATER, left, merge, passed, stageNow, UI, world } from './finish-kit'
import { lines } from './fixtures'
import { shownText, titles, openInbox } from './inbox-kit'
import { BOTTOM, FOLDER, registered, SLUG, UPPER, work } from './items-kit'
import { gate } from './registered-kit'
import { gateRow } from './status-kit'
import { slug } from '../view/inbox'

test('a plan whose pull requests are all green is handed off with a summary of each, also when done again', async ($, on) => {
  const row = { ...gateRow('F2', 'src/a.ts', 'deferred'), finding: 'GENERAL-1 src/a.ts:1 the `retry` path is *untested*', reason: 'covered by #31' }
  const summary = lines(
    `- #11 \`${BOTTOM}\` https://github.com/team/app/pull/11`,
    '  - Holds: T1 Writer',
    '  - Deferred: F2 GENERAL-1 src/a.ts:1 the `retry` path is *untested* (covered by #31)',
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
