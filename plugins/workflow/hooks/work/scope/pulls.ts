import { board } from '../state'
import type { PullView } from '../watch/model'
import { ownerOfBranch, type WorkRef } from './model'

/** The work a watched pull request stands with. A worktree that is a checkout on the board gives the repository, and the work of that repository that holds the pull request's branch is the answer, null when none does: the branch of the pull request, not what the worktree has checked out now, says whose it is. Without such a checkout, the one work that holds the branch, null when no work does or the works of two repositories do. */
export function ownerOfPull(pull: Pick<PullView, 'branch' | 'worktree'>): WorkRef | null {
  const checkout = pull.worktree ? board.checkouts.find(one => one.path === pull.worktree) : undefined

  return ownerOfBranch(pull.branch, checkout?.repo ?? null)
}
