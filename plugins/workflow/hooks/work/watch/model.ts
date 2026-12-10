import type { CiState, ReviewState } from '../state'

/** The line the watch-pr skill ends every post with, so its own replies never wake it. */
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

/** The session's watch request, written by the watch-pr skill and only read here. */
export type WatchRequest = {
  pulls: WatchTarget[]
  handledThrough: number
  pending: unknown[]
}

/** A comment, review or inline review comment on the watched pull request. */
export type Activity = {
  id: string
  kind: 'comment' | 'review' | 'inline'
  author: string
  url: string
  excerpt: string
}

/** The cheap part of a pull request's state, read on every check. */
export type Head = {
  state: ReviewState
  commit: string
  ci: CiState | null
  /** When the forge last saw the pull request change (a comment, review, push or merge); empty when it does not say. */
  updatedAt: string
}

/** What the forge reports about a watched pull request at one moment; `activity` is null when it was not read this time. */
export type Snapshot = Head & { activity: Activity[] | null }

/** How the watcher reads one forge's pull requests. */
export type PullReader = {
  head: (number: number) => Promise<Head>
  activity: (number: number) => Promise<Activity[]>
}

/** What changed, before it is numbered. */
type Change =
  | { kind: 'activity'; items: Activity[] }
  | { kind: 'ci'; state: CiState; commit: string }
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

/** What the sidebar and the band show about one watched pull request. */
export type PullView = {
  number: number
  branch: string
  state: ReviewState
  ci: CiState | null
  unhandled: number
  problem: string | null
}

/** What the sidebar and the band show about the watch. */
/** A fix or reply draft the watcher prepared and the person has not approved yet, as the request file lists it. */
export type PendingItem = { number: number; kind: string; summary: string; draft: string | null; files: string[] }

export type WatchView = { pulls: PullView[]; pending: number; items: PendingItem[] }

const KEPT_EVENTS = 50
const EXCERPT_LENGTH = 120

export function isEnded(state: ReviewState): state is 'merged' | 'closed' {
  return state === 'merged' || state === 'closed'
}

export function toActivity(
  kind: Activity['kind'],
  id: number | string,
  author: string | undefined,
  url: string | undefined,
  body: string | undefined,
): Activity | null {
  const text = body ?? ''

  if (text.includes(OWN_POST_MARKER)) return null

  return {
    id: `${kind}:${id}`,
    kind,
    author: author ?? 'unknown',
    url: url ?? '',
    excerpt: text.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim().slice(0, EXCERPT_LENGTH),
  }
}

/** A ledger with nothing seen yet, numbering its events above what the skill already handled. */
export function emptyLedger(handledThrough: number): Ledger {
  return { seq: handledThrough, wokeThrough: handledThrough, pulls: [], events: [] }
}

function record(number: number, snapshot: Snapshot, seen: string[], readAt: number, now: number): PullLedger {
  return {
    number,
    seen,
    state: snapshot.state,
    ci: snapshot.ci,
    commit: snapshot.commit,
    updatedAt: snapshot.updatedAt,
    checkedAt: now,
    readAt,
  }
}

function ciChange(before: PullLedger, snapshot: Snapshot): Change | null {
  const isChanged = snapshot.ci !== before.ci || snapshot.commit !== before.commit
  const isNewFailure = snapshot.ci === 'failed'
  const isRecovery = snapshot.ci === 'passed' && before.ci === 'failed'

  if (!isChanged || snapshot.ci === null || !(isNewFailure || isRecovery)) return null

  return { kind: 'ci', state: snapshot.ci, commit: snapshot.commit }
}

function changesSince(before: PullLedger, snapshot: Snapshot): Change[] {
  const seen = new Set(before.seen)
  const fresh = (snapshot.activity ?? []).filter(item => !seen.has(item.id))
  const ci = ciChange(before, snapshot)
  const found: Change[] = []

  if (fresh.length > 0) found.push({ kind: 'activity', items: fresh })

  if (ci !== null) found.push(ci)

  if (isEnded(snapshot.state) && !isEnded(before.state)) {
    found.push({ kind: 'ended', state: snapshot.state, commit: snapshot.commit })
  }

  return found
}

/** Folds one read of a pull request into the ledger: a quiet baseline the first time, numbered events after that. */
export function observe(ledger: Ledger, number: number, snapshot: Snapshot, now: number): Ledger {
  const before = ledger.pulls.find(pull => pull.number === number)
  const known = new Set(before?.seen ?? [])
  const added = (snapshot.activity ?? []).map(item => item.id).filter(id => !known.has(id))
  const found = before === undefined ? [] : changesSince(before, snapshot)
  const readAt = snapshot.activity === null ? (before?.readAt ?? 0) : now
  const pull = record(number, snapshot, [...known, ...added], readAt, now)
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
