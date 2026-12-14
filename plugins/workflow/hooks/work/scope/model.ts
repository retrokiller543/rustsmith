import type { Scope, WorkRef } from '../../../types'
import { checkoutOfBranch, checkoutPathsOf, newestUnmerged } from '../items/facts'
import { branchesIn, itemId, planId } from '../items/model'
import type { BoardItem, Checkout } from '../state'
import { board } from '../state'

export type { Scope, WorkRef }

/** The scope a session starts with, and the one a stored value that does not read stands for. */
export const AUTO: Scope = { kind: 'auto' }

/** The work an item of the board is, as the registry names it. */
export function refOf({ repo, item }: BoardItem): WorkRef {
  return { repo, id: itemId(item) }
}

/** Whether two references name the same work: the same id in the same repository, so a slug that two repositories hold is two works. A missing one is no work, which is not the same as another missing one. */
export function isSameWork(a: WorkRef | null, b: WorkRef | null): boolean {
  return a !== null && b !== null && a.repo === b.repo && a.id === b.id
}

/** The reference to a plan of a repository by its slug. */
export function planRef(repo: string, slug: string): WorkRef {
  return { repo, id: planId(slug) }
}

/** The item of the board a reference names; null when it is no longer registered. */
export function entryOf(work: WorkRef | null): BoardItem | null {
  return work === null ? null : (board.items.find(entry => isSameWork(refOf(entry), work)) ?? null)
}

/** The work a scope shows: for `auto` the newest unmerged work this session registered, for `item` that item, and for `none` nothing. An item that is no longer registered reads as `auto`. */
export function attached(scope: Scope): BoardItem | null {
  if (scope.kind === 'none') return null

  return (scope.kind === 'item' ? entryOf(scope) : null) ?? newestUnmerged()
}

/** The work that holds the worktree at `path`, as one of its branches has it checked out there; null for a worktree no work holds. */
export function ownerOfCheckout(path: string): WorkRef | null {
  const holder = board.items.find(entry => branchesIn(entry.item).some(branch => checkoutOfBranch(branch)?.path === path))

  return holder === undefined ? null : refOf(holder)
}

/** The work that holds the branch `name`, among the works of one repository when `repo` is given; null for a branch no work holds, and for one that the works of two repositories hold, since the name cannot tell them apart. */
export function ownerOfBranch(name: string, repo: string | null = null): WorkRef | null {
  const holders = board.items.filter(entry => (repo === null || entry.repo === repo) && branchesIn(entry.item).some(branch => branch.name === name)).map(refOf)
  const [first, ...rest] = holders

  return first !== undefined && rest.every(other => isSameWork(first, other)) ? first : null
}

/** Whether the board holds a checkout of the repository. */
function isOpen(repo: string): boolean {
  return board.checkouts.some(checkout => checkout.repo === repo)
}

/** Whether nobody knows which work of a repository on the board is whose, since its work items were never read. */
export function isUnread(repo: string): boolean {
  return !board.itemsRead.has(repo) && isOpen(repo)
}

/** Whether work is in a repository that has no checkout on the board, so that nothing is known of it here. */
export function isNotOpen(work: WorkRef | null): boolean {
  return work !== null && !isOpen(work.repo)
}

/** Whether the work was registered by this session. */
export function isOwnWork(work: WorkRef | null): boolean {
  return entryOf(work)?.isMine === true
}

/** The worktrees that no work holds. */
export function unheldCheckouts(): Checkout[] {
  return board.checkouts.filter(checkout => ownerOfCheckout(checkout.path) === null)
}

/** The worktrees a scope shows: those of the attached work, and without any those that no work holds. */
export function scopedCheckouts(scope: Scope): Checkout[] {
  const work = attached(scope)
  const held = work === null ? null : checkoutPathsOf(work.item)

  return held === null ? unheldCheckouts() : board.checkouts.filter(checkout => held.has(checkout.path))
}
