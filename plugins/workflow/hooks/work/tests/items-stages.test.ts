import { expect, test } from 'claude-code/testing'

import type { BranchFacts, PullFacts } from '../items/stages'
import { branchStage, handoffProblems, isPullRead, planStage, redReasons } from '../items/stages'

const PULL: PullFacts = { number: 12, state: 'open', ci: 'passed', openBotThreads: 0, isConflicted: false }

function facts(extra: Partial<BranchFacts> = {}): BranchFacts {
  return { isApproved: true, ticks: { done: 2, total: 2 }, hasPassed: true, pull: PULL, isMerged: false, isHandedOff: false, ...extra }
}

test('each stage follows from its own evidence', () => {
  expect(branchStage(facts({ isApproved: false, ticks: { done: 0, total: 2 }, pull: null }))).toBe('plan')
  expect(branchStage(facts({ ticks: { done: 1, total: 2 }, pull: null }))).toBe('build')
  expect(branchStage(facts({ pull: null }))).toBe('ship')
  expect(branchStage(facts())).toBe('green')
  expect(branchStage(facts({ isHandedOff: true }))).toBe('review')
  expect(branchStage(facts({ pull: { ...PULL, state: 'merged' } }))).toBe('merged')
})

test('a recorded merge counts without a pull request and whatever the ticks say', () => {
  expect(branchStage(facts({ isMerged: true, pull: null, ticks: { done: 0, total: 2 } }))).toBe('merged')
})

test('small work has no ticks, so its gate says when it is built, and an open pull request does too', () => {
  expect(branchStage(facts({ ticks: null, hasPassed: false, pull: null }))).toBe('build')
  expect(branchStage(facts({ ticks: null, hasPassed: true, pull: null }))).toBe('ship')
  expect(branchStage(facts({ ticks: null, hasPassed: false }))).toBe('green')
})

test('a pull request closed without merging takes the branch back to ship, handed off or not', () => {
  const closed = facts({ pull: { ...PULL, state: 'closed' }, isHandedOff: true })

  expect(branchStage(closed)).toBe('ship')
  expect(handoffProblems(closed)).toEqual(['#12 was closed without merging'])
})

test('no CI, no open bot thread, and what the forge does not say count as green', () => {
  const unknown: PullFacts = { ...PULL, ci: null, openBotThreads: null, isConflicted: null }

  expect(redReasons(unknown)).toEqual([])
  expect(branchStage(facts({ isHandedOff: true, pull: unknown }))).toBe('review')
})

test('a CI that was not read is not green, though nothing is red for it', () => {
  const unread: PullFacts = { ...PULL, ci: 'unread' }

  expect(isPullRead(unread)).toBe(false)
  expect(isPullRead(PULL)).toBe(true)
  expect(isPullRead({ ...PULL, ci: null })).toBe(true)
  expect(redReasons(unread)).toEqual([])
})

test('a handed-off branch that turns red is back at green, with the reason', () => {
  const red: [Partial<PullFacts>, string][] = [
    [{ ci: 'failed' }, 'CI of #12 failed'],
    [{ ci: 'running' }, 'CI of #12 still runs'],
    [{ openBotThreads: 1 }, '#12 has 1 open bot thread'],
    [{ openBotThreads: 2 }, '#12 has 2 open bot threads'],
    [{ isConflicted: true }, '#12 conflicts with its base'],
    [{ state: 'draft' }, '#12 is still a draft'],
  ]

  for (const [change, reason] of red) {
    const turned = facts({ isHandedOff: true, pull: { ...PULL, ...change } })

    expect(branchStage(turned)).toBe('green')
    expect(handoffProblems(turned)).toEqual([reason])
  }
})

test('what keeps a branch from being handed off is named for every stage before green', () => {
  expect(handoffProblems(facts({ isApproved: false }))).toEqual(['its plan is not approved'])
  expect(handoffProblems(facts({ ticks: { done: 1, total: 3 }, pull: null }))).toEqual(['2 of its 3 tasks are not ticked'])
  expect(handoffProblems(facts({ ticks: null, hasPassed: false, pull: null }))).toEqual(['its review gate has not passed'])
  expect(handoffProblems(facts({ pull: null }))).toEqual(['it has no pull request'])
  expect(handoffProblems(facts())).toEqual([])
  expect(handoffProblems(facts({ isMerged: true, pull: null }))).toEqual([])
})

test('an item is at the earliest stage of its branches, and at plan while it has none', () => {
  expect(planStage(['merged', 'green', 'review'])).toBe('green')
  expect(planStage(['merged', 'merged'])).toBe('merged')
  expect(planStage([])).toBe('plan')
})
