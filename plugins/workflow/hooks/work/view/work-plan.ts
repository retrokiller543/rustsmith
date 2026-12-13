import { waitingInReview } from '../inbox/collect'
import { branchFacts, checkoutOfBranch, hasPassed, isForgeStatusRead, isStageRead, itemStage, openFirst } from '../items/facts'
import type { WorkBranch, WorkItem } from '../items/model'
import { branchesIn, itemId, itemName } from '../items/model'
import { type BranchFacts, type Stage, branchStage, isPullRead, redReasons } from '../items/stages'
import type { BoardItem, CiState, Checkout, ForgeStatus, ReviewState, Run } from '../state'
import { board, checkoutsByRepo } from '../state'
import { shownLine } from './plan-text'
import { type Tone, baseName, forgeLine, keepFirst, plural, pullParts, pullRank, pullTone, reviewSummary, runsIn, uniqueKeys, unplacedRuns } from './shared'
import { NO_COPY, taskCount } from './tasks-plan'

/** How many items, branches in all, agents of one item or checkout, other checkouts, watched pull requests, problems of the watch, notes of one item and repositories the tab draws; the rest is counted. The engine refuses a drawing of more than 100,000 characters. */
export const LIMITS = { items: 12, branches: 60, runs: 6, checkouts: 12, pulls: 8, problems: 6, notes: 6, repos: 8 }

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

/** What an item can be cleaned up with: the name the work tool knows it by, and how many worktrees remain. */
export type CleanUp = { name: string; worktrees: number }

/** One work item as the tab draws it. `isDefault` marks the one card that is open without being asked, and `isSure` says that every fact its stage rests on was read. */
export type ItemCard = {
  key: string
  fold: string
  issue: string | null
  name: string
  stage: Stage
  isSure: boolean
  isMine: boolean
  isDefault: boolean
  status: string
  progress: { done: number; total: number } | null
  sections: TreeSection[]
  branchesLeftOut: number
  runs: Run[]
  runsLeftOut: number
  notes: string[]
  notesLeftOut: number
  cleanUp: CleanUp | null
}

/** A checkout no item holds: its branch, the repository when there are several, what is known of it and its agents. */
export type CheckoutLine = { key: string; name: string; repo: string | null; isHere: boolean; parts: Part[]; runs: Run[]; runsLeftOut: number }

/** A pull request the watch follows, with the parts of its state and the problem it could not be read with. */
export type PullLine = { key: string; number: number; branch: string; parts: string[]; tone: Tone; problem: string | null }

/** What the watch holds: its pull requests, what keeps the whole watch from going on, and how many replies wait. */
export type WatchLines = { pulls: PullLine[]; pullsLeftOut: number; problems: string[]; problemsLeftOut: number; pending: number }

/** The last read of one repository's forge, as a line. */
export type ForgeLine = { key: string; text: string; tone: Tone | null }

/** Everything the Work tab draws, read from the board. `searched` is set when no repository was found. */
export type WorkPlan = {
  own: ItemCard[]
  others: ItemCard[]
  itemsLeftOut: number
  checkouts: CheckoutLine[]
  checkoutsLeftOut: number
  searched: string | null
  runs: Run[]
  runsLeftOut: number
  watch: WatchLines | null
  forge: ForgeLine[]
  forgeLeftOut: number
}

/** The stages from which a pull request is expected to have its CI and its threads read. */
const READ_FROM: readonly Stage[] = ['green', 'review']

const STATE_TONE: Record<ReviewState, Tone | null> = { open: null, draft: 'warning', merged: 'success', closed: 'error' }

/** The part that tells a CI state: null is no CI, which is a fact and drawn plain. */
function ciPart(ci: CiState | null): Part {
  switch (ci) {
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
function isForgeRead(checkout: Checkout | null): boolean {
  return checkout !== null && isForgeStatusRead(board.forge.get(checkout.repo))
}

/** What a checkout's worktree holds that is not in a pull request yet. */
function workParts(checkout: Checkout): Part[] {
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

/** Whether a card is drawn open: the one that is open by itself, or one that was unfolded. A card drawn closed draws no branches. */
export function isCardOpen(card: Pick<ItemCard, 'isDefault' | 'fold'>, unfolded: ReadonlySet<string>): boolean {
  return card.isDefault || unfolded.has(card.fold)
}

/** The stacks of an item with their branches. A card that is drawn open takes at most `budget.branches` branches in all off the budget and draws them, and how many were left out is counted; a card drawn closed takes none and draws none. `lines` are the lines of every branch of the item, drawn or not. */
function treeOf(entry: BoardItem, key: string, budget: { branches: number }, isDrawn: boolean): { sections: TreeSection[]; leftOut: number; lines: BranchLine[] } {
  const { item } = entry
  const stacks = item.kind === 'plan' ? item.stacks.map(stack => ({ name: stack.name, base: stack.base, branches: stack.branches })) : [{ name: '', base: '', branches: [item.branch] }]
  const names = uniqueKeys(stacks.flatMap(stack => stack.branches.map(branch => `${key}:${branch.name}`)))
  const sectionKeys = uniqueKeys(stacks.map(stack => `${key}-stack-${stack.name}`))
  const every: BranchLine[] = []
  let at = 0
  let leftOut = 0

  const sections = stacks.map((stack, index): TreeSection => {
    const kept = isDrawn ? Math.min(stack.branches.length, Math.max(0, budget.branches)) : 0
    const all = stack.branches.map((branch, place) => branchLine(entry, branch, names[at + place] ?? `${key}-branch-${at + place}`))
    const lines = keepFirst(all, kept, line => (line.stage === 'merged' && !line.isHere ? 1 : 0))

    every.push(...all)
    at += stack.branches.length
    budget.branches -= kept
    leftOut += isDrawn ? stack.branches.length - kept : 0

    return { key: sectionKeys[index] ?? `${key}-stack-${index}`, heading: item.kind === 'plan' && stacks.length > 1 ? `${shownLine(stack.name)} · on ${shownLine(stack.base)}` : null, groups: groupsOf(itemId(item), lines, sectionKeys[index] ?? key) }
  })

  return { sections, leftOut, lines: every }
}

/** The runs of a list that are drawn: the agents at work first, then the finished ones, the newest first, and the first few of these; how many are left out is counted. */
export function someRuns(runs: readonly Run[]): { runs: Run[]; leftOut: number } {
  const running = runs.filter(run => run.status === 'running')
  const finished = runs.filter(run => run.status !== 'running').sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))

  return { runs: [...running, ...finished].slice(0, LIMITS.runs), leftOut: Math.max(0, runs.length - LIMITS.runs) }
}

/** The worktrees of an item that are still on the board. */
function worktreesOf(item: WorkItem): string[] {
  return branchesIn(item).flatMap(branch => (branch.worktree !== null && board.checkouts.some(checkout => checkout.path === branch.worktree) ? [branch.worktree] : []))
}

/** Whether a finished draft of this plan waits for the person's approval in Needs you. */
function isWaitingApproval(item: WorkItem): boolean {
  return item.kind === 'plan' && [...board.readyPlans.values()].some(plans => plans.some(plan => plan.slug === item.slug))
}

/** What a built item says when pull requests were closed without merging: its one pull request, or how many of its pull requests. */
function closedStatus(closed: number, branches: number): string {
  return branches === 1 ? 'built, its pull request was closed' : `built, ${plural(closed, 'pull request')} closed without merging`
}

/** The sentence under an item's name: where it stands, and what it waits on. */
function statusOf(entry: BoardItem, stage: Stage, lines: readonly BranchLine[], isSure: boolean, cleanUp: CleanUp | null): string {
  const held = lines.filter(branch => branch.isHeld).length
  const closed = lines.filter(branch => branch.isClosed).length

  if (cleanUp !== null) return `${plural(cleanUp.worktrees, 'worktree')} can be cleaned up`

  switch (stage) {
    case 'plan':
      return isWaitingApproval(entry.item) ? 'waiting for your approval' : 'draft, not approved yet'
    case 'build':
      return isSure ? 'being built' : 'being built, pull requests not read yet'
    case 'ship':
      return closed > 0 ? closedStatus(closed, lines.length) : isSure ? 'built, no pull request yet' : 'built, pull requests not read yet'
    case 'green':
      return held > 0 ? `${held} of ${plural(lines.length, 'pull request')} held` : isSure ? 'green, not handed off yet' : 'green so far, some facts not read'
    case 'review':
      return isSure ? 'with you for review' : 'with you for review, some facts not read'
    case 'merged':
      return 'merged'
  }
}

/** The name the work tool knows an item by: a plan's slug, an act's branch. */
function workName(item: WorkItem): string {
  return item.kind === 'plan' ? item.slug : item.branch.name
}

/** One item of the tab. */
function cardOf(entry: BoardItem, key: string, isDefault: boolean, unfolded: ReadonlySet<string>, budget: { branches: number }): ItemCard {
  const { item, isMine, progress } = entry
  const fold = `${FOLD_PREFIX}item:${itemId(item)}`
  const stage = itemStage(entry)
  const { sections, leftOut, lines } = treeOf(entry, key, budget, isCardOpen({ isDefault, fold }, unfolded))
  const atStage = lines.filter(branch => branch.stage === stage)
  const isSure = isStageRead(entry, stage)
  const worktrees = worktreesOf(item).length
  const cleanUp = isMine && stage === 'merged' && worktrees > 0 ? { name: workName(item), worktrees } : null
  const paths = new Set(branchesIn(item).flatMap(branch => checkoutOfBranch(branch)?.path ?? []))
  const notes = [...(item.kind === 'plan' && progress === null ? [NO_COPY] : []), ...entry.refusals]
  const { runs, leftOut: runsLeftOut } = someRuns([...paths].flatMap(path => runsIn(path)))

  return {
    key,
    fold,
    issue: item.issues[0] ?? null,
    name: shownLine(itemName(item)),
    stage,
    isSure,
    isMine,
    isDefault,
    status: statusOf(entry, stage, atStage, isSure, cleanUp),
    progress: taskCount(progress),
    sections,
    branchesLeftOut: leftOut,
    runs,
    runsLeftOut,
    notes: notes.slice(0, LIMITS.notes),
    notesLeftOut: Math.max(0, notes.length - LIMITS.notes),
    cleanUp,
  }
}

/** The paths of the checkouts that belong to a branch of an item, which the Work tab shows under their item and not again among the others. */
function claimedPaths(): Set<string> {
  return new Set(board.items.flatMap(({ item }) => branchesIn(item).flatMap(branch => checkoutOfBranch(branch)?.path ?? [])))
}

/** What a checkout's pull request and review say, in parts; a pull request nobody read is unknown, not absent. */
function checkoutParts(checkout: Checkout): Part[] {
  const pull = board.pullRequests.get(checkout.path)
  const summary = reviewSummary(checkout.records)
  const hasCi = pull !== undefined && pull.state !== 'closed'

  return [
    pull === undefined ? (isForgeRead(checkout) ? null : { text: 'PR ?', tone: null }) : { text: `#${pull.number} ${pull.state}`, tone: STATE_TONE[pull.state] },
    pull !== undefined && hasCi ? ciPart(pull.ci) : null,
    pull !== undefined && pull.comments > 0 ? { text: plural(pull.comments, 'comment'), tone: null } : null,
    summary === null ? null : { text: summary.text, tone: summary.tone },
    ...workParts(checkout),
    checkout.plan === null ? null : { text: `plan ${checkout.plan.done}/${checkout.plan.total}`, tone: null },
  ].filter(part => part !== null)
}

/** How much a checkout matters when only some are drawn, the lowest first: the one the person is in, then one with a failed CI, a failing or open review or findings that wait, then the rest. */
function checkoutRank(checkout: Checkout): number {
  const tone = reviewSummary(checkout.records)?.tone
  const isUrgent = board.pullRequests.get(checkout.path)?.ci === 'failed' || tone === 'error' || tone === 'warning' || waitingInReview(checkout) > 0

  if (checkout.isCurrent) return 0

  return isUrgent ? 1 : 2
}

/** The checkouts no item holds, in the order the board lists them; when there are more than `LIMITS.checkouts`, the ones that matter least are left out. */
function checkoutLines(): { lines: CheckoutLine[]; leftOut: number } {
  const claimed = claimedPaths()
  const free = board.checkouts.filter(checkout => !claimed.has(checkout.path))
  const isMany = checkoutsByRepo().size > 1

  const lines = keepFirst(free, LIMITS.checkouts, checkoutRank).map((checkout): CheckoutLine => {
    const { runs, leftOut } = someRuns(runsIn(checkout.path))

    return { key: `checkout-${checkout.path}`, name: checkout.branch === null ? '(detached HEAD)' : shownLine(checkout.branch), repo: isMany ? shownLine(baseName(checkout.repo)) : null, isHere: checkout.isCurrent, parts: [...checkoutParts(checkout), ...(checkout.isCurrent ? [{ text: '← here', tone: 'success' as const }] : [])], runs, runsLeftOut: leftOut }
  })

  return { lines, leftOut: Math.max(0, free.length - lines.length) }
}

/** The pull requests the watch follows, with what keeps it from going on. */
function watchLines(): WatchLines | null {
  const { watch } = board

  if (watch === null || (watch.pulls.length === 0 && watch.problems.length === 0 && watch.pending === 0)) return null

  const pulls = keepFirst(watch.pulls, LIMITS.pulls, pullRank)
  const keys = uniqueKeys(pulls.map(pull => `pull-${pull.number}`))

  return {
    pulls: pulls.map((pull, at) => ({ key: keys[at] ?? `pull-${at}`, number: pull.number, branch: shownLine(pull.branch), parts: pullParts(pull), tone: pullTone(pull), problem: pull.problem === null ? null : shownLine(pull.problem) })),
    pullsLeftOut: Math.max(0, watch.pulls.length - LIMITS.pulls),
    problems: watch.problems.slice(0, LIMITS.problems).map(shownLine),
    problemsLeftOut: Math.max(0, watch.problems.length - LIMITS.problems),
    pending: watch.pending,
  }
}

/** The tone of a forge read: an unreachable forge is an error. */
function forgeTone(status: ForgeStatus | undefined): Tone | null {
  return status?.kind === 'error' || status?.kind === 'unknown-host' ? 'error' : null
}

/** One line for each repository's forge, named after the repository when there are several. */
function forgeLines(): { lines: ForgeLine[]; leftOut: number } {
  const repos = [...checkoutsByRepo().keys()]
  const kept = keepFirst(repos, LIMITS.repos, repo => (forgeTone(board.forge.get(repo)) === 'error' ? 0 : 1))
  const keys = uniqueKeys(kept.map(repo => `forge-${repo}`))
  const shown = kept.map((repo, at) => {
    const status = board.forge.get(repo)

    return { key: keys[at] ?? `forge-${at}`, text: shownLine(`${repos.length > 1 ? `${baseName(repo)} · ` : ''}${forgeLine(status)}`), tone: forgeTone(status) }
  })

  return { lines: shown, leftOut: Math.max(0, repos.length - shown.length) }
}

/** What the Work tab draws, read from the board: this session's items, the newest with work not merged first and open, then the others, then what other sessions hold, the checkouts no item holds, the agents no worktree was found for, the watch and the forge. At most `LIMITS.items` items are kept, and `LIMITS.branches` branches of the items drawn open; the rest is counted. */
export function planWork(unfolded: ReadonlySet<string>): WorkPlan {
  const entries = board.items
  const keys = uniqueKeys(entries.map(({ item }) => `item-${itemId(item)}`))
  const mine = entries.flatMap((entry, at) => (entry.isMine ? [{ entry, at }] : []))
  const isOpen = ({ entry }: { entry: BoardItem }) => itemStage(entry) !== 'merged'
  const open = mine.findLast(isOpen)
  const ordered = [...openFirst(mine, isOpen), ...entries.flatMap((entry, at) => (entry.isMine ? [] : [{ entry, at }]))]
  const budget = { branches: LIMITS.branches }
  const kept = keepFirst(ordered, LIMITS.items, ({ entry }) => (itemStage(entry) === 'merged' ? 1 : 0)).map(({ entry, at }) => cardOf(entry, keys[at] ?? `item-${at}`, entry === open?.entry, unfolded, budget))
  const { lines: checkouts, leftOut: checkoutsLeftOut } = checkoutLines()
  const { runs, leftOut: runsLeftOut } = someRuns(unplacedRuns())
  const { lines: forge, leftOut: forgeLeftOut } = forgeLines()

  return {
    own: kept.filter(card => card.isMine),
    others: kept.filter(card => !card.isMine),
    itemsLeftOut: Math.max(0, ordered.length - kept.length),
    checkouts,
    checkoutsLeftOut,
    searched: board.checkouts.length === 0 ? (board.searched.length === 0 ? 'the session directory' : board.searched.map(shownLine).join(' or ')) : null,
    runs,
    runsLeftOut,
    watch: watchLines(),
    forge,
    forgeLeftOut,
  }
}
