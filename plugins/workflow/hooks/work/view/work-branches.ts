import { waitingInReview } from '../inbox/collect'
import { branchFacts, checkoutOfBranch, hasPassed, isForgeStatusRead } from '../items/facts'
import type { WorkBranch } from '../items/model'
import { itemId } from '../items/model'
import { type BranchFacts, type Stage, branchStage, isPullRead, redReasons } from '../items/stages'
import type { BoardItem, CiState, Checkout } from '../state'
import { board } from '../state'
import { shownLine } from './plan-text'
import { type Tone, keepFirst, plural, uniqueKeys } from './shared'

/** The prefix of the keys of folded items and runs of branches in the state of what is unfolded, which the other tabs share. */
export const FOLD_PREFIX = 'work-fold:'

/** A few words with the colour that marks them; none when they are plain. */
export type Part = { text: string; tone: Tone | null }

/** One branch of an item: its name and stage, the pull request it is known to have, what is known of it in short parts, and whether it may fold into a run of its neighbours: only a branch that is merged, or green with every fact read and nothing open, and with nothing changed or unpushed in its worktree. `isCiPassed` says that its CI passed, which a branch without CI lacks. */
export type BranchLine = { key: string; name: string; pull: number | null; stage: Stage; parts: Part[]; isFoldable: boolean; isHere: boolean; isHeld: boolean; isClosed: boolean; isRead: boolean; isCiPassed: boolean }

/** What the tree of a stack holds: a branch on a line of its own, or a run of two or more neighbours that fold to one line, named by the key it is kept under in the state of what is unfolded. */
export type TreeGroup = { kind: 'one'; key: string; branch: BranchLine } | { kind: 'run'; key: string; fold: string; label: string; parts: Part[]; branches: BranchLine[] }

/** A stack of a plan with its branches as groups; the heading is null when the item has one stack only. */
export type TreeSection = { key: string; heading: string | null; groups: TreeGroup[] }

/** The stages from which a pull request is expected to have its CI and its threads read. */
const READ_FROM: readonly Stage[] = ['green', 'review']

/** The part that tells a CI state: null is no CI, which is a fact and drawn plain. */
export function ciPart(ci: CiState | 'unread' | null): Part {
  switch (ci) {
    case 'unread':
      return { text: 'CI ?', tone: null }
    case 'passed':
      return { text: 'CI ✓', tone: 'success' }
    case 'failed':
      return { text: 'CI ✗', tone: 'error' }
    case 'running':
      return { text: 'CI …', tone: 'warning' }
    case null:
      return { text: 'no CI result', tone: null }
  }
}

/** Whether the forge of a checkout's repository was read, so that "no pull request" is a fact and not a gap. */
export function isForgeRead(checkout: Checkout | null): boolean {
  return checkout !== null && isForgeStatusRead(board.forge.get(checkout.repo))
}

/** What a checkout's worktree holds that is not in a pull request yet. */
export function workParts(checkout: Checkout): Part[] {
  return [
    checkout.changed > 0 ? { text: `${checkout.changed} changed`, tone: null } : null,
    checkout.unpushed > 0 ? { text: `${checkout.unpushed} unpushed`, tone: null } : null,
  ].filter(part => part !== null)
}

/** The review of a checkout: passed, or what its last review said, or that it has none. */
function reviewPart(checkout: Checkout): Part {
  const { review } = checkout.records

  if (hasPassed(checkout)) return { text: 'review ✓', tone: 'success' }

  if (review === null) return { text: 'no review yet', tone: null }

  return { text: `review ${review.verdict}${review.freshness === 'stale' ? ' (stale)' : ''}`, tone: review.verdict === 'failing' ? 'error' : null }
}

/** The parts of a branch whose stage is not merged: its pull request and CI, the threads that wait, its review and its worktree. */
function openParts(facts: BranchFacts, stage: Stage, checkout: Checkout | null): Part[] {
  const { pull, ticks } = facts
  const unread = READ_FROM.includes(stage) && (pull?.openBotThreads ?? null) === null
  const threads = pull?.openBotThreads ?? 0
  const waiting = checkout === null ? 0 : waitingInReview(checkout)
  const review = checkout !== null && stage !== 'plan' && stage !== 'build'
  const absent: Part = checkout === null ? { text: 'no worktree', tone: null } : isForgeRead(checkout) ? { text: 'no PR', tone: null } : { text: 'PR ?', tone: null }

  return [
    pull === null ? absent : pull.state === 'closed' ? { text: 'closed', tone: 'error' as const } : ciPart(pull.ci),
    pull?.state === 'draft' ? { text: 'draft', tone: 'warning' as const } : null,
    pull !== null && threads > 0 ? { text: plural(threads, 'open thread'), tone: 'warning' as const } : null,
    pull !== null && unread ? { text: 'threads ?', tone: null } : null,
    pull?.isConflicted === true ? { text: 'conflicts', tone: 'error' as const } : null,
    stage === 'build' && ticks !== null ? { text: `${ticks.done}/${ticks.total} tasks`, tone: null } : null,
    review ? reviewPart(checkout) : null,
    waiting > 0 ? { text: `${waiting} to decide`, tone: 'warning' as const } : null,
    ...(checkout === null ? [] : workParts(checkout)),
  ].filter(part => part !== null)
}

/** One branch of an item, drawn from the facts the board has of it. */
function branchLine(entry: BoardItem, branch: WorkBranch, key: string): BranchLine {
  const facts = branchFacts(entry, branch)
  const stage = branchStage(facts)
  const checkout = checkoutOfBranch(branch)
  const { pull } = facts
  const isMerged = stage === 'merged'
  const isHeld = pull !== null && stage === 'green' && redReasons(pull).length > 0
  const isClean = checkout === null || (checkout.changed === 0 && checkout.unpushed === 0 && waitingInReview(checkout) === 0)
  const isHere = checkout?.isCurrent === true
  const isGreen = READ_FROM.includes(stage) && isPullRead(pull) && isForgeRead(checkout) && !isHeld

  return {
    key,
    name: shownLine(branch.name),
    pull: pull?.number ?? branch.pull,
    stage,
    parts: [...(isMerged ? [{ text: 'merged', tone: 'success' as const }, ...(checkout === null ? [] : workParts(checkout))] : openParts(facts, stage, checkout)), ...(isHere ? [{ text: '← here', tone: 'success' as const }] : [])],
    isFoldable: !isHere && isClean && (isMerged || isGreen),
    isHere,
    isHeld,
    isClosed: stage === 'ship' && pull?.state === 'closed',
    isRead: isForgeRead(checkout),
    isCiPassed: pull?.ci === 'passed',
  }
}

/** What a run says of its branches: those that are merged and those that are green, each counted when the run holds both kinds. The green ones are said to have CI passed only when it did on every one of them, so that nothing is claimed of a branch it was not read for. */
function runParts(merged: number, green: number, isPassed: boolean): Part[] {
  const word = isPassed ? 'CI ✓' : 'green'

  if (merged === 0) return [{ text: word, tone: 'success' }]

  if (green === 0) return [{ text: 'merged', tone: 'success' }]

  return [{ text: `${merged} merged`, tone: 'success' }, { text: `${green} ${word}`, tone: 'success' }]
}

/** The run of branches as one line: the pull requests it covers, or how many branches, and that they are merged or green with nothing open. */
function runOf(item: string, branches: BranchLine[], key: string): TreeGroup {
  const numbers = branches.flatMap(branch => branch.pull ?? [])
  const merged = branches.filter(branch => branch.stage === 'merged').length
  const isPassed = branches.every(branch => branch.stage === 'merged' || branch.isCiPassed)
  const label = numbers.length === branches.length ? `#${Math.min(...numbers)}–#${Math.max(...numbers)} · ${plural(branches.length, 'PR')}` : `${branches.length} branches`

  return { kind: 'run', key, fold: `${FOLD_PREFIX}run:${item}:${branches[0]?.name ?? ''}`, label, parts: runParts(merged, branches.length - merged, isPassed), branches }
}

/** The branches of a stack as groups: each run of two or more neighbours that may fold is one group, any other branch stands alone. */
function groupsOf(item: string, branches: readonly BranchLine[], key: string): TreeGroup[] {
  const groups: TreeGroup[] = []
  let run: BranchLine[] = []

  const flush = () => {
    if (run.length >= 2) groups.push(runOf(item, run, `${key}-run-${run[0]?.key ?? ''}`))
    else groups.push(...run.map((branch): TreeGroup => ({ kind: 'one', key: `${key}-one-${branch.key}`, branch })))

    run = []
  }

  for (const branch of branches) {
    if (branch.isFoldable) run.push(branch)
    else {
      flush()
      groups.push({ kind: 'one', key: `${key}-one-${branch.key}`, branch })
    }
  }

  flush()

  return groups
}

/** The stacks of an item with their branches. The card takes at most `budget.branches` branches in all off the budget and draws them, the live ones of every stack before the merged ones, each in stack order, and how many were left out is counted. `lines` are the lines of every branch of the item, drawn or not. */
export function treeOf(entry: BoardItem, key: string, budget: { branches: number }): { sections: TreeSection[]; leftOut: number; lines: BranchLine[] } {
  const { item } = entry
  const stacks = item.kind === 'plan' ? item.stacks.map(stack => ({ name: stack.name, base: stack.base, branches: stack.branches })) : [{ name: '', base: '', branches: [item.branch] }]
  const names = uniqueKeys(stacks.flatMap(stack => stack.branches.map(branch => `${key}:${branch.name}`)))
  const sectionKeys = uniqueKeys(stacks.map(stack => `${key}-stack-${stack.name}`))
  let at = 0

  const all = stacks.map(stack => {
    const lines = stack.branches.map((branch, place) => branchLine(entry, branch, names[at + place] ?? `${key}-branch-${at + place}`))

    at += stack.branches.length

    return lines
  })
  const every = all.flat()
  const kept = new Set(keepFirst(every, budget.branches, line => (line.stage === 'merged' && !line.isHere ? 1 : 0)))
  const sections = stacks.map((stack, index): TreeSection => {
    const sectionKey = sectionKeys[index] ?? `${key}-stack-${index}`

    return { key: sectionKey, heading: item.kind === 'plan' && stacks.length > 1 ? `${shownLine(stack.name)} · on ${shownLine(stack.base)}` : null, groups: groupsOf(itemId(item), (all[index] ?? []).filter(line => kept.has(line)), sectionKey) }
  })

  budget.branches -= kept.size

  return { sections, leftOut: every.length - kept.size, lines: every }
}
