import type { EngineInterface } from 'claude-code'

import type { Consent, ReadyPlan, WorkItem } from './items/model'
import type { Records } from './records'
import type { WatchView } from './watch/model'

/** Which implementer subagent a running agent is. */
export type Tier = 'junior' | 'standard' | 'senior'

/** A code forge the sidebar knows how to read. */
export type ForgeKind = 'github' | 'forgejo'

/** The lifecycle of a pull request, normalised across forges. */
export type ReviewState = 'open' | 'draft' | 'merged' | 'closed'

/** The combined CI result of a pull request's head commit. */
export type CiState = 'running' | 'passed' | 'failed'

/** What is known of the CI of a pull request: its state, null for a pull request without CI, and `'unread'` when its status could not be read, which is not the same as none. */
export type CiRead = CiState | 'unread' | null

/** One pull request the user opened from a worktree branch. */
export type PullRequest = {
  number: number
  state: ReviewState
  comments: number
  commit: string
  url: string
  ci: CiRead
}

/** A task of a plan (`T3`, `Review`) or a step of one (`T1.2`, indented under `T1`): title, tier, the tasks it waits for, and `parent`, the task a step belongs to. */
export type PlanTask = { id: string; title: string; done: boolean; tier: Tier; dependsOn: string[]; parent: string | null }

/** The plan whose `**Branch:**` line names a worktree's branch: its tasks, how many are ticked, the files each task or step names by its ID, and its unanswered questions. */
export type PlanProgress = { slug: string; done: number; total: number; tasks: PlanTask[]; questions: string[]; files: ReadonlyMap<string, readonly string[]> }

/** The progress of a plan registered as work: its tasks ticked when any copy of the plan has them ticked, and `merged`, the IDs ticked in the plan on the remote-tracking branch of a stack's base, which only a merge brings there. */
export type ItemProgress = PlanProgress & { merged: ReadonlySet<string> }

/** A work item a repository's registry holds, with the repository that holds it, the progress of its plan (null for an act or a plan no copy of which could be read), why copies were left out, and whether this session registered it. */
export type BoardItem = { repo: string; item: WorkItem; progress: ItemProgress | null; refusals: readonly string[]; isMine: boolean }

/** A git worktree of a repository the sidebar found, and its local state. */
export type Checkout = {
  path: string
  /** The repository's primary worktree, which groups its checkouts and names its origin. */
  repo: string
  branch: string | null
  head: string | null
  isCurrent: boolean
  changed: number
  unpushed: number
  plan: PlanProgress | null
  records: Records
}

/** How an implementer subagent run ended, or that it still runs. */
export type RunStatus = 'running' | 'completed' | 'failed' | 'stopped'

/** A branch checked out in a worktree and the commit at its tip. */
export type BranchTip = { name: string; head: string | null }

/** The worktree a brief sent a run to, with the repository it belonged to and the branch it had on the board when the run started, which the agent cannot change. */
export type Home = { worktree: string; repo: string; branch: string | null }

/** An implementer subagent started in this session. */
export type Run = {
  agentId: string
  tier: Tier
  label: string
  model: string
  startedAt: number
  endedAt: number | null
  status: RunStatus
  lastTool: string | null
  checkout: string | null
  /** Whether the prompt named the worktree with a `**Worktree:**` line: such a run stays there, any other follows the files it touches. */
  isNamed: boolean
  /** Where the run may commit by itself; null unless the brief names one known checkout, exactly and on a line of its own. */
  home: Home | null
}

/** Why pull requests are or are not shown. */
export type ForgeStatus =
  | { kind: 'waiting' }
  | { kind: 'no-origin' }
  | { kind: 'unknown-host'; host: string }
  | { kind: 'error'; forge: ForgeKind; message: string }
  | { kind: 'ok'; forge: ForgeKind; readAt: number }

/** Everything the pane and the band draw; rebuilt from its sources after a reload. `gone` holds the sessions that hold work and are gone, as the last refresh found them; a session that still runs, or that could not be told about, is not in it. `itemsFailed` holds the repositories found whose work items the latest refresh could not read, by their `repo` path, whether or not they were read before. `searched` holds the folders searched for repositories, shown when none was found. `pullRequests` holds the pull requests by the path of the checkout whose branch they come from. `forge` holds the last forge read of each repository, by its `repo` path. `readyPlans` holds the finished drafts of this session that wait on the person, by their repository's `repo` path. `consents` holds the questions of this session about giving up or taking over work that wait on the person, by their repository's `repo` path. `items` holds the work items of every repository found, as the last refresh that could read them did. `itemsRead` holds the repositories found whose work items were read at least once, by their `repo` path; of any other nobody knows which session holds what. */
export type Board = {
  checkouts: Checkout[]
  searched: string[]
  pullRequests: Map<string, PullRequest>
  runs: Map<string, Run>
  forge: Map<string, ForgeStatus>
  watch: WatchView | null
  readyPlans: Map<string, ReadyPlan[]>
  consents: Map<string, Consent[]>
  items: BoardItem[]
  itemsRead: Set<string>
  itemsFailed: Set<string>
  gone: Set<string>
}

export const board: Board = {
  checkouts: [],
  searched: [],
  pullRequests: new Map(),
  runs: new Map(),
  forge: new Map(),
  watch: null,
  readyPlans: new Map(),
  consents: new Map(),
  items: [],
  itemsRead: new Set(),
  itemsFailed: new Set(),
  gone: new Set(),
}

export function repaint($: EngineInterface) {
  $.ui.invalidate('ui.render')
}

export function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`)
}

export function checkoutAt(path: string): Checkout | null {
  const matches = board.checkouts.filter(checkout => isInside(path, checkout.path))

  return matches.sort((a, b) => b.path.length - a.path.length)[0] ?? null
}

/** The repository the session is in, the one the `work` tool acts on; null when the session is in none. */
export function currentRepo(): string | null {
  return board.checkouts.find(checkout => checkout.isCurrent)?.repo ?? null
}

/** The checkouts grouped by repository, in the order the repositories were found. */
export function checkoutsByRepo(): Map<string, Checkout[]> {
  const groups = new Map<string, Checkout[]>()

  for (const checkout of board.checkouts) groups.set(checkout.repo, [...(groups.get(checkout.repo) ?? []), checkout])

  return groups
}
