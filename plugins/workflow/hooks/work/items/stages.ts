import { capitalised } from '../one-line'
import type { CiState, ReviewState } from '../state'

/** The stages of work, in order. */
export const STAGES = ['plan', 'build', 'ship', 'green', 'review', 'merged'] as const

/** Where a branch or a whole item stands: being planned, built, taken through its gate to a pull request, driven to green, with the person for review, or merged. */
export type Stage = (typeof STAGES)[number]

/** What the stage of a branch needs of its pull request. `ci` is null without CI and `'unread'` when its status could not be read, `openBotThreads` null while nobody read them, and `isConflicted` null when the forge does not say. */
export type PullFacts = { number: number; state: ReviewState; ci: CiState | 'unread' | null; openBotThreads: number | null; isConflicted: boolean | null }

/** The evidence the stage of one branch is read from. `ticks` counts the branch's tasks, null for work without any, whose gate stands in for them; `isMerged` also holds for a branch whose merge was recorded and whose pull request is not read any more. */
export type BranchFacts = {
  isApproved: boolean
  ticks: { done: number; total: number } | null
  hasPassed: boolean
  pull: PullFacts | null
  isMerged: boolean
  isHandedOff: boolean
}

/** What keeps an open pull request from being green, in words; none when it is. No CI counts as green, and so does what nobody could tell: threads that were not read, a CI status that was not, and a conflict the forge does not report; `isPullRead` tells those apart. */
export function redReasons({ number, state, ci, openBotThreads, isConflicted }: PullFacts): string[] {
  const threads = openBotThreads ?? 0

  return [
    state === 'draft' ? `#${number} is still a draft` : null,
    ci === 'failed' ? `CI of #${number} failed` : null,
    ci === 'running' ? `CI of #${number} still runs` : null,
    threads > 0 ? `#${number} has ${threads} open bot thread${threads === 1 ? '' : 's'}` : null,
    isConflicted === true ? `#${number} conflicts with its base` : null,
  ].filter(reason => reason !== null)
}

/** Whether what a green pull request rests on was read: the pull request is known, its threads were read and so was its CI. No CI is a fact, so a null `ci` counts as read. */
export function isPullRead(pull: PullFacts | null): boolean {
  return pull !== null && pull.openBotThreads !== null && pull.ci !== 'unread'
}

/** A stage as a word with a capital. */
export function stageName(stage: Stage): string {
  return capitalised(stage)
}

/** Whether a pull request in this state is open or a draft, the only states in which it still stands for its branch. */
export function isOpenState(state: ReviewState): boolean {
  return state === 'open' || state === 'draft'
}

/** Whether a pull request is open or a draft, the only states in which it still stands for its branch. */
export function isOpen(pull: PullFacts | null): pull is PullFacts {
  return pull !== null && isOpenState(pull.state)
}

/** Whether a branch is built: all its tasks are ticked, or, for work without tasks, its gate passed or its pull request is open. */
function isBuilt({ ticks, hasPassed, pull }: BranchFacts): boolean {
  return ticks === null ? hasPassed || isOpen(pull) : ticks.done === ticks.total
}

/** The stage of one branch. A pull request closed without merging counts as none, so the branch is back at ship; one that was handed off and is red again is back at green. */
export function branchStage(facts: BranchFacts): Stage {
  const { isApproved, pull, isMerged, isHandedOff } = facts

  if (isMerged || pull?.state === 'merged') return 'merged'

  if (!isApproved) return 'plan'

  if (!isBuilt(facts)) return 'build'

  if (!isOpen(pull)) return 'ship'

  return isHandedOff && redReasons(pull).length === 0 ? 'review' : 'green'
}

/** The stage of a whole item: the earliest of its branches, and plan while it has none. */
export function planStage(stages: readonly Stage[]): Stage {
  return STAGES.find(stage => stages.includes(stage)) ?? 'plan'
}

/** Why a branch cannot be handed to the person yet, in words; none when it is merged or its pull request is green. */
export function handoffProblems(facts: BranchFacts): string[] {
  const { ticks, pull } = facts

  switch (branchStage(facts)) {
    case 'plan':
      return ['its plan is not approved']
    case 'build':
      return [ticks === null ? 'its review gate has not passed' : `${ticks.total - ticks.done} of its ${ticks.total} tasks are not ticked`]
    case 'ship':
      return [pull === null ? 'it has no pull request' : `#${pull.number} was closed without merging`]
    case 'green':
    case 'review':
      return pull === null ? [] : redReasons(pull)
    case 'merged':
      return []
  }
}
