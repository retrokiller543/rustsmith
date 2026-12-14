import type { PullView } from '../watch/model'
import { ownerOfBranch, ownerOfCheckout, type WorkRef } from './model'

/** The work a watched pull request stands with: the one that holds its checkout, and when it names none or no work holds it, the one that holds its branch; null when no work does, or when the works of two repositories hold the branch. */
export function ownerOfPull(pull: Pick<PullView, 'branch' | 'worktree'>): WorkRef | null {
  const byCheckout = pull.worktree ? ownerOfCheckout(pull.worktree) : null

  return byCheckout ?? ownerOfBranch(pull.branch)
}
