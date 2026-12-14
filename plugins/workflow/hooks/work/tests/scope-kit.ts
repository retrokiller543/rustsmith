import { test as run } from 'claude-code/testing'

import type { Scope } from '../../../types'
import type { WorkItem } from '../items/model'
import type { BoardItem, Checkout } from '../state'
import type { PullView } from '../watch/model'
import { board } from '../state'
import type { TestEngine, TestOn } from './fixtures'
import { bareBranch, planOf } from './items-kit'

/** Two repositories, which can hold a plan of the same slug each. */
export const REPO_A = '/w/app'
export const REPO_B = '/w/other'

/** Empties the board, as a test that set it up leaves it. */
export function clearBoard() {
  Object.assign(board, { checkouts: [], items: [], runs: new Map(), forge: new Map(), pullRequests: new Map(), watch: null, readyPlans: new Map(), consents: new Map(), itemsRead: new Set(), itemsFailed: new Set(), gone: new Set() })
}

/** A test of what a board that the test sets up shows, which is left empty after it. */
export function boardTest(name: string, body: ($: TestEngine, on: TestOn) => void | Promise<void>) {
  run(name, async ($, on) => {
    try {
      await body($, on)
    } finally {
      clearBoard()
    }
  })
}

/** An item as the board holds it, of this session unless told otherwise. */
export function entryOf(item: WorkItem, repo = REPO_A, isMine = true): BoardItem {
  return { repo, item, progress: null, refusals: [], isMine }
}

/** A plan of the slug whose one branch has a worktree at `worktree`, as the board holds it. */
export function planIn(slug: string, worktree: string | null, repo = REPO_A, isMine = true): BoardItem {
  return entryOf({ ...planOf(slug, [bareBranch(`feat/${slug}`, { worktree })]), session: isMine ? 's1' : 's2' }, repo, isMine)
}

/** A checkout of a repository at a path, on a branch. */
export function checkoutAtPath(path: string, repo = REPO_A, branch: string | null = 'main'): Checkout {
  return { path, repo, branch, head: 'abc', isCurrent: false, changed: 0, unpushed: 0, plan: null, records: { review: null, gate: null, decisions: [] } }
}

/** Puts these items and checkouts on the board, as a refresh that read the work items of their repositories does. */
export function setBoard(items: BoardItem[], checkouts: Checkout[] = []) {
  Object.assign(board, { items, checkouts, itemsRead: new Set(checkouts.map(checkout => checkout.repo)), itemsFailed: new Set() })
}

/** Two repositories, each with a plan `x` whose branch `feat/x` has a checkout, put on the board; the plans are returned. */
export function sameBranchInTwoRepos(): { app: BoardItem; other: BoardItem } {
  const app = planIn('x', '/w/app-x', REPO_A)
  const other = planIn('x', '/w/other-x', REPO_B)

  setBoard([app, other], [checkoutAtPath('/w/app-x', REPO_A, 'feat/x'), checkoutAtPath('/w/other-x', REPO_B, 'feat/x')])

  return { app, other }
}

/** Makes the session's kept scope this one, as if the person had attached it before. */
export function keptScope(on: TestOn, scope: Scope) {
  on('state.get', { plugin: 'workflow', key: 'scope' } as object, () => ({ value: { value: scope, version: 1 } }))
}

/** Makes the session's kept scope one that cannot be read. */
export function unreadableScope(on: TestOn, why: string) {
  on('state.get', { plugin: 'workflow', key: 'scope' } as object, () => ({ deny: why }))
}

/** A pull request the watch follows, on the branch `b<number>` unless `extra` says another, with no problem. */
export function watchedPull(number: number, extra: Partial<PullView> = {}): PullView {
  return { number, branch: `b${number}`, worktree: '', state: 'open', ci: null, openBotThreads: null, isConflicted: null, unhandled: 0, problem: null, ...extra }
}

/** Makes the questions the session kept ones that cannot be read. */
export function unreadableQuestions(on: TestOn, why: string) {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: why }))
}
