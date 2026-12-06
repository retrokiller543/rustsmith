import type { CiState, ReviewState } from '../state'

/** The line the watch-pr skill ends every post with, so its own replies never wake it. */
export const OWN_POST_MARKER = '<!-- workflow:watch-pr -->'

/** The session's watch request, written by the watch-pr skill and only read here. */
export type WatchRequest = {
  number: number
  branch: string
  /** The checkout the pull request's branch lives in, absolute; empty when the request names none. */
  worktree: string
  /** The repository as `host/owner/repo` or a remote URL, for a pull request with no local checkout; empty when not given. */
  repo: string
  handledThrough?: number
  pending?: unknown[]
}

/** A comment, review or inline review comment on the watched pull request. */
export type Activity = {
  id: string
  kind: 'comment' | 'review' | 'inline'
  author: string
  url: string
  excerpt: string
}

/** What the forge reports about the watched pull request at one moment. */
export type Snapshot = {
  state: ReviewState
  commit: string
  ci: CiState | null
  activity: Activity[]
}

/** What changed, before it is numbered. */
type Change =
  | { kind: 'activity'; items: Activity[] }
  | { kind: 'ci'; state: CiState; commit: string }
  | { kind: 'ended'; state: 'merged' | 'closed'; commit: string }

/** Something new the watch-pr skill has to look at, numbered in the order it was seen. */
export type WatchEvent = Change & { seq: number; at: number }

/** The watcher's own record of what it has seen and announced; written only here. */
export type Ledger = {
  number: number
  seen: string[]
  state: ReviewState
  ci: CiState | null
  commit: string
  seq: number
  wokeThrough: number
  checkedAt: number
  events: WatchEvent[]
}

/** What the sidebar and the band show about the watch. */
export type WatchView = {
  number: number
  branch: string
  state: ReviewState
  ci: CiState | null
  unhandled: number
  pending: number
  problem: string | null
}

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

export function baseline(number: number, snapshot: Snapshot, now: number): Ledger {
  return {
    number,
    seen: snapshot.activity.map(item => item.id),
    state: snapshot.state,
    ci: snapshot.ci,
    commit: snapshot.commit,
    seq: 0,
    wokeThrough: 0,
    checkedAt: now,
    events: [],
  }
}

function ciChange(before: Ledger, snapshot: Snapshot): Change | null {
  const isChanged = snapshot.ci !== before.ci || snapshot.commit !== before.commit
  const isNewFailure = snapshot.ci === 'failed'
  const isRecovery = snapshot.ci === 'passed' && before.ci === 'failed'

  if (!isChanged || snapshot.ci === null || !(isNewFailure || isRecovery)) return null

  return { kind: 'ci', state: snapshot.ci, commit: snapshot.commit }
}

export function advance(before: Ledger, snapshot: Snapshot, now: number): Ledger {
  const seen = new Set(before.seen)
  const fresh = snapshot.activity.filter(item => !seen.has(item.id))
  const ci = ciChange(before, snapshot)
  const found: Change[] = []
  let seq = before.seq

  if (fresh.length > 0) found.push({ kind: 'activity', items: fresh })

  if (ci !== null) found.push(ci)

  if (isEnded(snapshot.state) && !isEnded(before.state)) {
    found.push({ kind: 'ended', state: snapshot.state, commit: snapshot.commit })
  }

  const events = found.map((change): WatchEvent => {
    seq += 1

    return { ...change, seq, at: now }
  })

  return {
    ...before,
    seen: [...before.seen, ...fresh.map(item => item.id)],
    state: snapshot.state,
    ci: snapshot.ci,
    commit: snapshot.commit,
    seq,
    checkedAt: now,
    events: [...before.events, ...events].slice(-KEPT_EVENTS),
  }
}
