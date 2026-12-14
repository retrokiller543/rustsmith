import { expect, test } from 'claude-code/testing'

import { tabCounts } from '../pane-titles'
import { AUTO, attached, isOwnWork, isSameWork, ownerOfBranch, ownerOfCheckout, scopedCheckouts } from '../scope/model'
import { attach } from '../scope/attach'
import { lastScope, readScope } from '../scope/state'
import type { ReviewResult } from '../records'
import { fakeEngine } from './engine-kit'
import { boardTest, checkoutAtPath, planIn, refTo, REPO_A, REPO_B, setBoard } from './scope-kit'

const OLDER = planIn('older', '/w/app-older')
const NEWER = planIn('newer', '/w/app-newer')
const THEIRS = planIn('theirs', '/w/app-theirs', REPO_A, false)
const SAME_IN_B = planIn('older', '/w/other-older', REPO_B)
const STRAY = checkoutAtPath('/w/app-stray')
const CHECKOUTS = [checkoutAtPath('/w/app-older', REPO_A, 'feat/older'), checkoutAtPath('/w/app-newer', REPO_A, 'feat/newer'), checkoutAtPath('/w/app-theirs', REPO_A, 'feat/theirs'), STRAY]
const OTHER_CHECKOUT = checkoutAtPath('/w/other-older', REPO_B, 'feat/older')

boardTest('auto is the newest unmerged work this session registered, and the work of another session is not', () => {
  setBoard([OLDER, NEWER, THEIRS])

  expect(attached(AUTO)).toBe(NEWER)
})

boardTest('auto is no work while this session registered none', () => {
  setBoard([THEIRS])

  expect(attached(AUTO)).toBeNull()
})

boardTest('an attached item is the work shown, also when it is another session\'s', () => {
  setBoard([OLDER, NEWER, THEIRS])

  expect(attached({ kind: 'item', ...refTo(THEIRS) })).toBe(THEIRS)
  expect(attached({ kind: 'item', ...refTo(OLDER) })).toBe(OLDER)
})

boardTest('an item that is no longer registered reads as auto', () => {
  setBoard([OLDER, NEWER])

  expect(attached({ kind: 'item', repo: REPO_A, id: 'plan:gone' })).toBe(NEWER)
})

boardTest('none shows no work, whatever this session registered', () => {
  setBoard([OLDER, NEWER])

  expect(attached({ kind: 'none' })).toBeNull()
})

boardTest('a slug that two repositories hold names two works', () => {
  setBoard([OLDER, SAME_IN_B], [...CHECKOUTS, OTHER_CHECKOUT])

  expect(isSameWork(refTo(OLDER), refTo(SAME_IN_B))).toBe(false)
  expect(attached({ kind: 'item', ...refTo(SAME_IN_B) })).toBe(SAME_IN_B)
  expect(attached({ kind: 'item', ...refTo(OLDER) })).toBe(OLDER)
  expect(ownerOfCheckout('/w/other-older')).toEqual(refTo(SAME_IN_B))
  expect(ownerOfBranch('feat/older')).toBeNull()
})

boardTest('no work is the same as no other work', () => {
  expect(isSameWork(null, null)).toBe(false)
  expect(isSameWork(null, { repo: REPO_A, id: 'plan:a' })).toBe(false)
})

boardTest('the work that holds a worktree or a branch is told, and none for one that no work holds', () => {
  setBoard([OLDER, THEIRS], CHECKOUTS)

  expect(ownerOfCheckout('/w/app-theirs')).toEqual(refTo(THEIRS))
  expect(ownerOfBranch('feat/older')).toEqual(refTo(OLDER))
  expect(ownerOfCheckout('/w/app-stray')).toBeNull()
  expect(ownerOfBranch('feat/stray')).toBeNull()
  expect(isOwnWork(refTo(OLDER))).toBe(true)
  expect(isOwnWork(refTo(THEIRS))).toBe(false)
  expect(isOwnWork(null)).toBe(false)
})

boardTest('the worktrees shown are those of the attached work, and without any those that no work holds', () => {
  setBoard([OLDER, NEWER, THEIRS], CHECKOUTS)

  expect(scopedCheckouts(AUTO).map(({ path }) => path)).toEqual(['/w/app-newer'])
  expect(scopedCheckouts({ kind: 'item', ...refTo(THEIRS) }).map(({ path }) => path)).toEqual(['/w/app-theirs'])
  expect(scopedCheckouts({ kind: 'none' }).map(({ path }) => path)).toEqual(['/w/app-stray'])
})

test('a session without a kept scope is on auto, and the scope that was kept is read back', async () => {
  const { $ } = fakeEngine()

  expect(await readScope($)).toEqual(AUTO)

  await attach($, { kind: 'item', repo: REPO_A, id: 'plan:older' })

  expect(await readScope($)).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:older' })
  expect(lastScope()).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:older' })

  await attach($, { kind: 'none' })

  expect(await readScope($)).toEqual({ kind: 'none' })
})

test('a stored value that names no scope reads as auto', async () => {
  const { $ } = fakeEngine({ stored: { scope: { kind: 'item', repo: '', id: 5 } } })

  expect(await readScope($)).toEqual(AUTO)
})

test('a scope that cannot be kept rejects and stays as it was', async () => {
  const { $ } = fakeEngine({ brokenWrite: 'the store is locked' })

  await attach(fakeEngine().$, { kind: 'none' })
  await expect(attach($, AUTO)).rejects.toThrow('the store is locked')
  expect(lastScope()).toEqual({ kind: 'none' })
})

test('a scope that cannot be read rejects, so that it is never taken for auto', async () => {
  const { $ } = fakeEngine({ brokenState: 'the store is gone' })

  await expect(readScope($)).rejects.toThrow('the store is gone')
})

/** A checkout whose last review holds this many failed findings and one that passed. */
function reviewedWith(path: string, repo: string, branch: string, failed: number) {
  const result = (status: ReviewResult['status']): ReviewResult => ({ id: 'GENERAL-1', by: 'rules:reviewer', status, file: null, line: null, summary: '', text: '', fix: '', isFixLong: false })
  const review = { head: 'abc', fingerprint: 'f', at: 'then', scope: 'working tree', verdict: 'failing' as const, results: [...Array.from({ length: failed }, () => result('fail')), result('pass')], failedTools: [], freshness: 'current' as const }
  const checkout = checkoutAtPath(path, repo, branch)

  return { ...checkout, records: { ...checkout.records, review } }
}

boardTest('the Review tab counts the failed findings of the worktrees of the shown work only', async () => {
  const { $ } = fakeEngine()
  const reviewed = [reviewedWith('/w/app-older', REPO_A, 'feat/older', 1), reviewedWith('/w/app-theirs', REPO_A, 'feat/theirs', 2), reviewedWith('/w/app-stray', REPO_A, 'main', 4)]
  const counts: Record<string, unknown> = {}

  setBoard([OLDER, THEIRS], reviewed)

  try {
    for (const [name, scope] of [['older', { kind: 'item', ...refTo(OLDER) }], ['theirs', { kind: 'item', ...refTo(THEIRS) }], ['none', { kind: 'none' }]] as const) {
      await attach($, scope)
      counts[name] = tabCounts().review
    }
  } finally {
    await attach($, AUTO)
  }

  expect(counts).toEqual({ older: 1, theirs: 2, none: 4 })
})
