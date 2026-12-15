import { baseName } from '../base-name'
import { waitingInReview } from '../inbox/collect'
import { checkoutPathsOf, isItemForgeRead, isStageRead, isUnmerged, itemStage } from '../items/facts'
import type { WorkItem } from '../items/model'
import { branchesIn, itemId, itemName, workName } from '../items/model'
import { type Stage, stageName } from '../items/stages'
import { attached, isSameWork, refOf, type Scope, unheldCheckouts, type WorkRef } from '../scope/model'
import type { Outside } from '../scope/inbox'
import type { BoardItem, Checkout, ForgeStatus, ReviewState, Run } from '../state'
import { board, checkoutsByRepo, currentRepo } from '../state'
import { ownerOfPull } from '../scope/pulls'
import type { PullView, WatchView } from '../watch/model'
import { shownLine } from './plan-text'
import { type Tone, forgeLine, keepFirst, plural, pullParts, pullRank, pullTone, reviewSummary, runsIn, uniqueKeys, unplacedRuns } from './shared'
import { NO_COPY, taskCount } from './tasks-plan'
import { type BranchLine, type Part, type TreeSection, ciPart, isForgeRead, treeOf, workParts } from './work-branches'

/** How many items, branches in all, agents of one item or checkout, other checkouts, watched pull requests, problems of the watch, notes of one item and repositories the tab draws; the rest is counted. The engine refuses a drawing of more than 100,000 characters. */
export const LIMITS = { items: 12, branches: 60, runs: 6, checkouts: 12, pulls: 8, problems: 6, notes: 6, repos: 8 }

const STATE_TONE: Record<ReviewState, Tone | null> = { open: null, draft: 'warning', merged: 'success', closed: 'error' }

/** What an item can be cleaned up with: the name the work tool knows it by, and how many worktrees remain. */
export type CleanUp = { name: string; worktrees: number }

/** The attached work item as the tab draws it. `isSure` says that every fact its stage rests on was read, `takeOver` names the item for the work tool when its session is gone, and `isInThisRepo` that the item is in the repository the work tool acts on, so that Clean up and Take over can be offered. */
export type ItemCard = {
  key: string
  issue: string | null
  name: string
  stage: Stage
  isSure: boolean
  isMine: boolean
  status: string
  progress: { done: number; total: number } | null
  sections: TreeSection[]
  branchesLeftOut: number
  runs: Run[]
  runsLeftOut: number
  notes: string[]
  notesLeftOut: number
  cleanUp: CleanUp | null
  takeOver: string | null
  isInThisRepo: boolean
}

/** A piece of work the session is not attached to: what it is called by `/work attach`, its stage, the repository when there are several, and whether this session registered it. */
export type OtherItem = { key: string; ref: WorkRef; name: string; stage: string; repo: string | null; isMine: boolean }

/** The work the session is not attached to: how many items there are, the first of them, and what waits in Needs you outside the shown work, null when that could not be read. `unowned` counts the items that belong to no work. */
export type OtherWork = { total: number; items: OtherItem[]; itemsLeftOut: number; needYou: number | null; unowned: number }

/** A checkout no item holds: its branch, the repository when there are several, what is known of it and its agents. */
export type CheckoutLine = { key: string; name: string; repo: string | null; isHere: boolean; parts: Part[]; runs: Run[]; runsLeftOut: number }

/** A pull request the watch follows, with the parts of its state and the problem it could not be read with. */
export type PullLine = { key: string; number: number; branch: string; parts: string[]; tone: Tone; problem: string | null }

/** What the watch holds: its pull requests, what keeps the whole watch from going on, and how many replies wait. */
export type WatchLines = { pulls: PullLine[]; pullsLeftOut: number; problems: string[]; problemsLeftOut: number; pending: number }

/** The last read of one repository's forge, as a line. */
export type ForgeLine = { key: string; text: string; tone: Tone | null }

/** Everything the Work tab draws, read from the board: the attached item as a card, the other work, the checkouts no work holds, and the pull requests of the watch that are not the attached work's, which stand under `Other work` when work is attached. `searched` is set when no repository was found. */
export type WorkPlan = {
  attached: ItemCard | null
  other: OtherWork
  pullsElsewhere: PullLine[]
  pullsElsewhereLeftOut: number
  checkouts: CheckoutLine[]
  checkoutsLeftOut: number
  searched: string | null
  runs: Run[]
  runsLeftOut: number
  watch: WatchLines | null
  forge: ForgeLine[]
  forgeLeftOut: number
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

/** What a built item says when pull requests were closed without merging: its one pull request, or how many of its pull requests; `, last read` when the forge could not be read since, as the pull request may be open again. */
function closedStatus(closed: number, branches: number, isSure: boolean): string {
  const status = branches === 1 ? 'built, its pull request was closed' : `built, ${plural(closed, 'pull request')} closed without merging`

  return isSure ? status : `${status}, last read`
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
      return closed > 0 ? closedStatus(closed, lines.length, isItemForgeRead(entry)) : isSure ? 'built, no pull request yet' : 'built, pull requests not read yet'
    case 'green':
      return held > 0 ? `${held} of ${plural(lines.length, 'pull request')} held` : isSure ? 'green, not handed off yet' : 'green so far, some facts not read'
    case 'review':
      return isSure ? 'with you for review' : 'with you for review, some facts not read'
    case 'merged':
      return 'merged'
  }
}

/** One item of the tab. */
function cardOf(entry: BoardItem, key: string, budget: { branches: number }): ItemCard {
  const { item, isMine, progress } = entry
  const stage = itemStage(entry)
  const { sections, leftOut, lines } = treeOf(entry, key, budget)
  const atStage = lines.filter(branch => branch.stage === stage)
  const isSure = isStageRead(entry, stage)
  const worktrees = worktreesOf(item).length
  const cleanUp = isMine && stage === 'merged' && worktrees > 0 ? { name: workName(item), worktrees } : null
  const notes = [...(item.kind === 'plan' && progress === null ? [NO_COPY] : []), ...entry.refusals]
  const { runs, leftOut: runsLeftOut } = someRuns([...checkoutPathsOf(item)].flatMap(path => runsIn(path)))

  return {
    key,
    issue: item.issues[0] ?? null,
    name: shownLine(itemName(item)),
    stage,
    isSure,
    isMine,
    status: statusOf(entry, stage, atStage, isSure, cleanUp),
    progress: taskCount(progress),
    sections,
    branchesLeftOut: leftOut,
    runs,
    runsLeftOut,
    notes: notes.slice(0, LIMITS.notes),
    notesLeftOut: Math.max(0, notes.length - LIMITS.notes),
    cleanUp,
    takeOver: !isMine && stage !== 'merged' && board.gone.has(item.session) ? workName(item) : null,
    isInThisRepo: entry.repo === currentRepo(),
  }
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
  const free = unheldCheckouts()
  const isMany = checkoutsByRepo().size > 1

  const lines = keepFirst(free, LIMITS.checkouts, checkoutRank).map((checkout): CheckoutLine => {
    const { runs, leftOut } = someRuns(runsIn(checkout.path))

    return { key: `checkout-${checkout.path}`, name: checkout.branch === null ? '(detached HEAD)' : shownLine(checkout.branch), repo: isMany ? shownLine(baseName(checkout.repo)) : null, isHere: checkout.isCurrent, parts: [...checkoutParts(checkout), ...(checkout.isCurrent ? [{ text: '← here', tone: 'success' as const }] : [])], runs, runsLeftOut: leftOut }
  })

  return { lines, leftOut: Math.max(0, free.length - lines.length) }
}

/** The watched pull requests as lines, the first `LIMITS.pulls` of them, and how many are left out. */
function pullLines(pulls: readonly PullView[]): { lines: PullLine[]; leftOut: number } {
  const kept = keepFirst(pulls, LIMITS.pulls, pullRank)
  const keys = uniqueKeys(kept.map(pull => `pull-${pull.number}`))
  const lines = kept.map((pull, at) => ({ key: keys[at] ?? `pull-${at}`, number: pull.number, branch: shownLine(pull.branch), parts: pullParts(pull), tone: pullTone(pull), problem: pull.problem === null ? null : shownLine(pull.problem) }))

  return { lines, leftOut: Math.max(0, pulls.length - lines.length) }
}

/** How many fixes and replies wait for the person in the shown work: the entries of the watch for a shown pull request; with nothing attached also those for a pull request the watch does not follow, and those that name none. */
function pendingIn(watch: WatchView, shown: readonly PullView[], ref: WorkRef | null): number {
  const isShownNumber = (number: number) => shown.some(pull => pull.number === number)
  const isFollowed = (number: number) => watch.pulls.some(pull => pull.number === number)
  const unnamed = watch.pending - watch.items.length
  const own = watch.items.filter(item => (isShownNumber(item.number) || (ref === null && !isFollowed(item.number)))).length

  return own + (ref === null ? unnamed : 0)
}

/** The watch: the pull requests of the shown work with what keeps it from going on, which is always drawn, and the other pull requests of the watch, which stand with the other work. Without attached work the shown ones are those whose branch no work holds. */
function watchLines(ref: WorkRef | null): { watch: WatchLines | null; elsewhere: ReturnType<typeof pullLines> } {
  const { watch } = board

  if (watch === null) return { watch: null, elsewhere: { lines: [], leftOut: 0 } }

  const isShown = (pull: PullView) => (ref === null ? ownerOfPull(pull) === null : isSameWork(ownerOfPull(pull), ref))
  const shown = pullLines(watch.pulls.filter(isShown))
  const elsewhere = pullLines(watch.pulls.filter(pull => !isShown(pull)))
  const pending = pendingIn(watch, watch.pulls.filter(isShown), ref)
  const isEmpty = shown.lines.length === 0 && watch.problems.length === 0 && pending === 0

  return {
    watch: isEmpty ? null : { pulls: shown.lines, pullsLeftOut: shown.leftOut, problems: watch.problems.slice(0, LIMITS.problems).map(shownLine), problemsLeftOut: Math.max(0, watch.problems.length - LIMITS.problems), pending },
    elsewhere,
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

/** The registered work that is not attached, this session's before that of others, each as a line to attach to; the first `LIMITS.items`, those not merged before those that are, and the rest counted. `outside` is what waits in Needs you beyond the shown work, null when that could not be read. */
function otherWork(shown: BoardItem | null, outside: Outside | null): OtherWork {
  const entries = board.items.filter(entry => entry !== shown)
  const ordered = [...entries.filter(entry => entry.isMine), ...entries.filter(entry => !entry.isMine)]
  const keys = uniqueKeys(ordered.map(({ item }) => `other-${itemId(item)}`))
  const isMany = checkoutsByRepo().size > 1
  const lines = ordered.map((entry, at): OtherItem => ({ key: keys[at] ?? `other-${at}`, ref: refOf(entry), name: shownLine(workName(entry.item)), stage: stageName(itemStage(entry)), repo: isMany ? shownLine(baseName(entry.repo)) : null, isMine: entry.isMine }))
  const kept = keepFirst(lines.map((line, at) => ({ line, entry: ordered[at] })), LIMITS.items, ({ entry }) => (entry !== undefined && isUnmerged(entry) ? 0 : 1)).map(({ line }) => line)

  return { total: ordered.length, items: kept, itemsLeftOut: ordered.length - kept.length, needYou: outside?.count ?? null, unowned: shown === null ? 0 : (outside?.unowned ?? 0) }
}

/** What the Work tab draws, read from the board and the scope: the attached item as a card, the other registered work, the checkouts no work holds, the agents no worktree was found for, the watch and the forge. At most `LIMITS.branches` branches of the card are kept, and `LIMITS.items` other items; the rest is counted. */
export function planWork(scope: Scope, outside: Outside | null): WorkPlan {
  const work = attached(scope)
  const keys = uniqueKeys(board.items.map(({ item }) => `item-${itemId(item)}`))
  const at = board.items.findIndex(entry => entry === work)
  const card = work === null ? null : cardOf(work, keys[at] ?? `item-${at}`, { branches: LIMITS.branches })
  const { lines: checkouts, leftOut: checkoutsLeftOut } = checkoutLines()
  const { runs, leftOut: runsLeftOut } = someRuns(unplacedRuns())
  const { lines: forge, leftOut: forgeLeftOut } = forgeLines()
  const { watch, elsewhere } = watchLines(work === null ? null : refOf(work))

  return {
    attached: card,
    other: otherWork(work, outside),
    pullsElsewhere: elsewhere.lines,
    pullsElsewhereLeftOut: elsewhere.leftOut,
    checkouts,
    checkoutsLeftOut,
    searched: board.checkouts.length === 0 ? (board.searched.length === 0 ? 'the session directory' : board.searched.map(shownLine).join(' or ')) : null,
    runs,
    runsLeftOut,
    watch,
    forge,
    forgeLeftOut,
  }
}
