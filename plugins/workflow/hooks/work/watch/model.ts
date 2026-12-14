import type { CiState, ReviewState } from '../state'
import { cleanLine, cut, keptName, webUrl } from './clean'

/** The last line of every post of the watch-pr skill, so its own replies never wake it. */
export const OWN_POST_MARKER = '<!-- workflow:watch-pr -->'

/** One pull request the session watches. */
export type WatchTarget = {
  number: number
  branch: string
  /** The checkout the pull request's branch lives in, absolute; empty when the request names none. */
  worktree: string
  /** The repository as `host/owner/repo` or a remote URL, for a pull request with no local checkout; empty when not given. */
  repo: string
}

/** The session's watch request, written by the watch-pr skill and only read here; an entry of `pending` is null when it names no pull request, which still counts. */
export type WatchRequest = {
  pulls: WatchTarget[]
  handledThrough: number
  pending: (PendingItem | null)[]
  /** What the lead did under a grant, each entry shown once in Needs you. */
  done: DoneItem[]
}

/** Something the lead did under a grant without asking, as the request file lists it; `done` stands for a kind this version does not know, and `at` is empty when the entry names no time. */
export type DoneItem = { number: number; kind: 'fix' | 'reply' | 'done'; summary: string; url: string | null; at: string }

/** Whether the author of a post may write to the repository: `unknown` when the forge does not say, which counts as a stranger. */
export type Access = 'writer' | 'stranger' | 'unknown'

/** A comment, review or inline review comment on the watched pull request. */
export type Activity = {
  id: string
  kind: 'comment' | 'review' | 'inline'
  author: string
  url: string
  excerpt: string
  /** Whether an automated account wrote it. */
  isBot: boolean
  access: Access
  /** The review thread it belongs to, null for a plain comment or when the forge has no threads. */
  thread: { id: string; isResolved: boolean } | null
}

/** One CI check of the head commit. */
export type Check = { name: string; state: CiState }

/** What the key of every done entry starts with, and no other notice's. */
export const DONE_PREFIX = 'd:'

/** What tells one done entry from another: its pull request, kind, time, link and summary. */
export function doneKey(item: DoneItem): string {
  return `${DONE_PREFIX}${item.number}:${item.kind}:${item.at}:${item.url ?? ''}:${item.summary}`
}

/** The cheap part of a pull request's state, read on every check. What a forge tells only together with the activity is empty here. */
export type Head = {
  state: ReviewState
  commit: string
  ci: CiState | null
  /** Each CI check by name; empty when the forge lists none. */
  checks: Check[]
  /** Whether the pull request cannot be merged as it is; null when the forge does not say. */
  isConflicted: boolean | null
  /** The branch the pull request targets; empty when the forge does not say. */
  base: string
  /** The newest commit of that branch now, not when the pull request was last pushed; empty when the branch is gone or the read does not say. */
  baseCommit: string
  /** When the forge last saw the pull request change (a comment, review, push or merge); empty when it does not say. */
  updatedAt: string
}

/** What the forge reports about a watched pull request at one moment; `activity` is null when it was not read this time. */
export type Snapshot = Head & { activity: Activity[] | null }

/** What reading the activity answers: the comments and reviews, and the newest commit of the base from a forge whose head does not tell it. */
export type ActivityRead = { activity: Activity[]; baseCommit?: string }

/** Whether an item was not seen before: only the authors of such items are worth asking the forge about. */
export type IsNew = (id: string) => boolean

/** How the watcher reads one forge's pull requests: the head on every check, the activity when it may have changed. */
export type PullReader = {
  head: (number: number) => Promise<Head>
  activity: (number: number, isNew: IsNew) => Promise<ActivityRead>
}

/** What changed, before it is numbered. The `failing` checks of a failed CI are all of them, or only the new ones when more fail later on a commit that already failed. */
type Change =
  | { kind: 'activity'; items: Activity[] }
  | { kind: 'ci'; state: CiState; commit: string; failing: string[] }
  | { kind: 'conflict'; commit: string }
  | { kind: 'base-moved'; from: string; to: string; commit: string }
  | { kind: 'ended'; state: 'merged' | 'closed'; commit: string }

/** Something new about one watched pull request, numbered across the whole watch in the order it was seen. */
export type WatchEvent = Change & { number: number; seq: number; at: number }

/** What the watcher has seen of one pull request. */
export type PullLedger = {
  number: number
  seen: string[]
  state: ReviewState
  ci: CiState | null
  commit: string
  /** The checks that failed on this commit since CI last passed, each announced once; null in a ledger from before they were kept. */
  failing: string[] | null
  /** The last conflict state the forge gave; kept when a later read says nothing. */
  isConflicted: boolean | null
  /** The last base branch the forge gave; empty when never given. */
  base: string
  /** The last commit the forge gave for that base branch; empty when never given. */
  baseCommit: string
  /** How many unresolved review threads a bot started, by the last read of the activity; null before the first one. */
  openBotThreads: number | null
  updatedAt: string
  /** When its head was last read. */
  checkedAt: number
  /** When its comments and reviews were last read. */
  readAt: number
}

/** The watcher's own record of what it has seen and announced; written only here. */
export type Ledger = {
  seq: number
  wokeThrough: number
  pulls: PullLedger[]
  events: WatchEvent[]
}

/** What the sidebar and the band show about one watched pull request. `worktree` is the checkout the pull request's branch lives in, absolute; empty when the watch request names none. `openBotThreads` counts the unresolved review threads a bot started, by the last read of the activity, null before the first one. `isConflicted` is the last conflict state the forge gave, null when it never said. */
export type PullView = {
  number: number
  branch: string
  worktree: string
  state: ReviewState
  ci: CiState | null
  openBotThreads: number | null
  isConflicted: boolean | null
  unhandled: number
  problem: string | null
}

/** A fix or reply draft the watcher prepared and the person has not approved yet, as the request file lists it: `id` is null when the entry has none, and `digest` is the SHA-256 of everything an approval covers, as the file spells it. */
export type PendingItem = { number: number; id: string | null; kind: string; summary: string; draft: string | null; files: string[]; digest: string }

/** What tells one pending entry from another: its pull request, kind, summary and the digest, so a draft or a file list that changes is a new entry without an answer. */
export function pendingKey({ number, kind, summary, digest }: PendingItem): string {
  return `a:${number}:${kind}:${summary}:${digest}`
}

/** What the sidebar and the band show about the watch; `problems` are what keeps the whole watch from going on, such as a file of a newer version. */
export type WatchView = { pulls: PullView[]; pending: number; items: PendingItem[]; done: DoneItem[]; problems: string[] }

const KEPT_EVENTS = 50
const EXCERPT_LENGTH = 120

export function isEnded(state: ReviewState): state is 'merged' | 'closed' {
  return state === 'merged' || state === 'closed'
}

/** Whether a login is the account in use; false when either is not known. Forges compare logins without regard to case. */
export function isAccount(login: string | undefined, account: string | null): boolean {
  return login !== undefined && login !== '' && login.toLowerCase() === account?.toLowerCase()
}

/** Whether the watch-pr skill wrote a post: its last line that is not empty is the marker, and the account in use wrote it. A post that only quotes the marker, and any post while the account is not known, is not. */
export function isOwnPost(login: string | undefined, body: string | null | undefined, account: string | null): boolean {
  const last = (body ?? '').trimEnd().split('\n').at(-1)?.trim()

  return last === OWN_POST_MARKER && isAccount(login, account)
}

/** Whether a person wrote the item who is not known to have write access: what they ask for waits for a yes. */
export function isFromStranger(item: Activity): boolean {
  return !item.isBot && item.access !== 'writer'
}

/** The id of an item across the kinds, which the forges number apart. */
export function activityId(kind: Activity['kind'], id: number | string): string {
  return `${kind}:${id}`
}

export function toActivity(
  kind: Activity['kind'],
  id: number | string,
  author: string | undefined,
  url: string | undefined,
  body: string | undefined,
  origin: Pick<Activity, 'isBot' | 'access' | 'thread'> = { isBot: false, access: 'unknown', thread: null },
): Activity {
  return {
    id: activityId(kind, id),
    kind,
    author: keptName(author ?? '') || 'unknown',
    url: webUrl(url) ?? '',
    excerpt: cut(cleanLine((body ?? '').replace(/<!--[\s\S]*?-->/g, '')), EXCERPT_LENGTH),
    ...origin,
  }
}

/** A ledger with nothing seen yet, numbering its events above what the skill already handled. */
export function emptyLedger(handledThrough: number): Ledger {
  return { seq: handledThrough, wokeThrough: handledThrough, pulls: [], events: [] }
}

function idNumber(item: Activity): number {
  return Number(item.id.slice(item.id.indexOf(':') + 1))
}

/**
 * The unresolved review threads a bot started. A thread's first comment is the one with the lowest id, since
 * both forges number comments upward.
 */
export function countOpenBotThreads(activity: readonly Activity[]): number {
  const starters = new Map<string, Activity>()

  for (const item of activity) {
    const starter = item.thread === null ? undefined : starters.get(item.thread.id)

    if (item.thread !== null && (starter === undefined || idNumber(item) < idNumber(starter))) starters.set(item.thread.id, item)
  }

  return [...starters.values()].filter(item => item.isBot && item.thread?.isResolved === false).length
}

function record(
  number: number,
  snapshot: Snapshot,
  before: PullLedger | undefined,
  seen: string[],
  readAt: number,
  now: number,
): PullLedger {
  const isSameBase = snapshot.base === '' || snapshot.base === before?.base

  return {
    number,
    seen,
    state: snapshot.state,
    ci: snapshot.ci,
    commit: snapshot.commit,
    failing: failedSoFar(before, snapshot),
    isConflicted: snapshot.isConflicted ?? before?.isConflicted ?? null,
    base: snapshot.base === '' ? (before?.base ?? '') : snapshot.base,
    baseCommit: snapshot.baseCommit === '' && isSameBase ? (before?.baseCommit ?? '') : snapshot.baseCommit,
    openBotThreads: snapshot.activity === null ? (before?.openBotThreads ?? null) : countOpenBotThreads(snapshot.activity),
    updatedAt: snapshot.updatedAt,
    checkedAt: now,
    readAt,
  }
}

/** The names of the failed checks, clean and each once; one without a name that can be shown is left out. */
function failedChecks(snapshot: Snapshot): string[] {
  const names = snapshot.checks.filter(check => check.state === 'failed').map(check => keptName(check.name))

  return [...new Set(names)].filter(name => name !== '')
}

/** The checks to remember as failed: those of the commit so far and those of this read; a new commit or a passed CI starts over. */
function failedSoFar(before: PullLedger | undefined, snapshot: Snapshot): string[] {
  const isGoingOn = before?.commit === snapshot.commit && snapshot.ci !== 'passed'

  return [...new Set([...(isGoingOn ? (before?.failing ?? []) : []), ...failedChecks(snapshot)])]
}

/** The event of checks that failed after CI had already failed on the same commit: it names only those. A ledger that does not say which failed before raises none. */
function laterFailure(before: PullLedger, snapshot: Snapshot): Change | null {
  const known = before.failing
  const failing = known === null ? [] : failedChecks(snapshot).filter(name => !known.includes(name))

  return failing.length === 0 ? null : { kind: 'ci', state: 'failed', commit: snapshot.commit, failing }
}

function ciChange(before: PullLedger, snapshot: Snapshot): Change | null {
  const isChanged = snapshot.ci !== before.ci || snapshot.commit !== before.commit
  const isFailure = snapshot.ci === 'failed'
  const isRecovery = snapshot.ci === 'passed' && before.ci === 'failed'

  if (snapshot.ci === null || !(isFailure || isRecovery)) return null

  if (!isChanged) return isFailure ? laterFailure(before, snapshot) : null

  return { kind: 'ci', state: snapshot.ci, commit: snapshot.commit, failing: failedChecks(snapshot) }
}

function conflictChange(before: PullLedger, snapshot: Snapshot): Change | null {
  if (before.isConflicted === true || snapshot.isConflicted !== true) return null

  return { kind: 'conflict', commit: snapshot.commit }
}

function baseChange(before: PullLedger, snapshot: Snapshot, watched: readonly string[]): Change | null {
  if (before.base === '' || snapshot.base === '') return null

  const isRetargeted = before.base !== snapshot.base
  const hasNewCommits = before.baseCommit !== '' && snapshot.baseCommit !== '' && before.baseCommit !== snapshot.baseCommit
  const isWatchedBranch = watched.includes(snapshot.base)

  if (!isRetargeted && !(hasNewCommits && isWatchedBranch)) return null

  return { kind: 'base-moved', from: keptName(before.base), to: keptName(snapshot.base), commit: snapshot.baseCommit }
}

/** What is new since the last read. Of a pull request that ended, its CI, conflicts and base no longer matter; its new comments and reviews still do, and later ones too. */
function changesSince(before: PullLedger, snapshot: Snapshot, watched: readonly string[]): Change[] {
  const seen = new Set(before.seen)
  const fresh = (snapshot.activity ?? []).filter(item => !seen.has(item.id))
  const activity: Change[] = fresh.length > 0 ? [{ kind: 'activity', items: fresh }] : []
  const others = [ciChange(before, snapshot), conflictChange(before, snapshot), baseChange(before, snapshot, watched)]

  if (isEnded(snapshot.state)) {
    return isEnded(before.state) ? activity : [...activity, { kind: 'ended', state: snapshot.state, commit: snapshot.commit }]
  }

  return [...activity, ...others.filter(change => change !== null)]
}

/**
 * Folds one read of a pull request into the ledger: a quiet baseline the first time, numbered events after that.
 * `watched` lists the branches of the other watched pull requests of the same repository: new commits on one of
 * them count as a moved base.
 */
export function observe(
  ledger: Ledger,
  number: number,
  snapshot: Snapshot,
  now: number,
  watched: readonly string[] = [],
): Ledger {
  const before = ledger.pulls.find(pull => pull.number === number)
  const known = new Set(before?.seen ?? [])
  const added = (snapshot.activity ?? []).map(item => item.id).filter(id => !known.has(id))
  const found = before === undefined ? [] : changesSince(before, snapshot, watched)
  const readAt = snapshot.activity === null ? (before?.readAt ?? 0) : now
  const pull = record(number, snapshot, before, [...known, ...added], readAt, now)
  let seq = ledger.seq
  const events = found.map((change): WatchEvent => {
    seq += 1

    return { ...change, number, seq, at: now }
  })

  return {
    ...ledger,
    seq,
    pulls: [...ledger.pulls.filter(other => other.number !== number), pull].sort((a, b) => a.number - b.number),
    events: [...ledger.events, ...events].slice(-KEPT_EVENTS),
  }
}

/** Drops what the ledger holds about pull requests the request no longer names. */
export function keepOnly(ledger: Ledger, numbers: readonly number[]): Ledger {
  const wanted = new Set(numbers)
  const isKept = (item: { number: number }) => wanted.has(item.number)

  if (ledger.pulls.every(isKept) && ledger.events.every(isKept)) return ledger

  return { ...ledger, pulls: ledger.pulls.filter(isKept), events: ledger.events.filter(isKept) }
}
