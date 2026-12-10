import type { EngineInterface } from 'claude-code'

import { CliError } from '../cli'
import { reachHost, readOrigin } from '../forge'
import type { Origin } from '../origin'
import { parseRepo } from '../origin'
import { board, repaint } from '../state'
import type { WatchPaths } from './files'
import { readLedger, readRequest, removeLedger, watchPaths, writeLedger } from './files'
import { forgejoReader } from './forgejo'
import { gitHubReader } from './github'
import type { Ledger, PendingItem, PullLedger, Snapshot, WatchEvent, WatchRequest, WatchTarget } from './model'
import { emptyLedger, isEnded, keepOnly, observe } from './model'

/** How often each open pull request's head (state, commit, CI) is read: one cheap call. */
const CHECK_EVERY_MS = 30_000
/** How long comments and reviews may go unread while the forge reports no change. */
const READ_EVERY_MS = 600_000
const RETRY_EVERY_MS = 60_000

/** Why the last read of a pull request failed, and when. */
type Failure = { at: number; problem: string }

/** The last failed read of each watched pull request, by its number; cleared by a good read. */
const failures = new Map<number, Failure>()

let inFlight: Promise<void> | null = null
let isForced = false

export function forceWatchPoll() {
  isForced = true
}

/** The checkout to read the origin of when the request names neither a repo nor a worktree. */
function guessRoot(branch: string): string | null {
  const repos = new Set(board.checkouts.map(checkout => checkout.repo))
  const onBranch = board.checkouts.find(checkout => checkout.branch === branch)

  return onBranch?.path ?? (repos.size === 1 ? (board.checkouts[0]?.path ?? null) : null)
}

/** The repository of the watched pull request: from the request's worktree, else its repo, else a checkout on the board. */
async function originOf($: EngineInterface, target: WatchTarget): Promise<Origin> {
  const named = parseRepo(target.repo)
  const root = target.worktree === '' ? guessRoot(target.branch) : target.worktree
  const isNamed = target.worktree === '' && target.repo !== ''

  if (isNamed && named === null) throw new CliError('watch', `cannot read repo "${target.repo}"; write it as host/owner/repo`)

  if (isNamed && named !== null) return named

  if (root === null) throw new CliError('watch', 'no repository found; set worktree or repo in the request')

  const origin = await readOrigin($, root)

  if (origin === null) throw new CliError('watch', `no origin remote in ${root}`)

  return origin
}

/** Reads a pull request's head, and its comments and reviews only when the forge says it changed or they are old. */
async function readSnapshot($: EngineInterface, target: WatchTarget, before: PullLedger | undefined, now: number): Promise<Snapshot> {
  const origin = await originOf($, target)
  const forge = await reachHost($, origin.host)

  if (forge === null) throw new CliError('watch', `${origin.host}: no gh or tea login for this host`)

  const reader = forge.kind === 'github' ? gitHubReader($, origin) : forgejoReader($, origin, forge.login)
  const head = await reader.head(target.number)
  const isChanged = before === undefined || head.updatedAt === '' || head.updatedAt !== before.updatedAt
  const isOld = now - (before?.readAt ?? 0) >= READ_EVERY_MS

  return { ...head, activity: isChanged || isOld ? await reader.activity(target.number) : null }
}

function isDue(pull: PullLedger | undefined, failure: Failure | undefined, now: number): boolean {
  if (failure !== undefined && now - failure.at < RETRY_EVERY_MS) return false

  if (pull === undefined || isForced) return true

  return !isEnded(pull.state) && now - pull.checkedAt >= CHECK_EVERY_MS
}

async function readOne($: EngineInterface, target: WatchTarget, before: PullLedger | undefined, now: number): Promise<Snapshot | null> {
  try {
    const snapshot = await readSnapshot($, target, before, now)

    failures.delete(target.number)

    return snapshot
  } catch (error) {
    failures.set(target.number, { at: now, problem: error instanceof CliError ? error.message : 'forge read failed' })

    return null
  }
}

/** Reads every watched pull request that is due and folds what changed into the ledger. */
async function poll($: EngineInterface, request: WatchRequest, before: Ledger, now: number): Promise<Ledger> {
  const pullOf = (target: WatchTarget) => before.pulls.find(pull => pull.number === target.number)
  const due = request.pulls.filter(target => isDue(pullOf(target), failures.get(target.number), now))

  isForced = false

  const reads = await Promise.all(due.map(async target => ({ target, snapshot: await readOne($, target, pullOf(target), now) })))
  const started = reads.filter(read => read.snapshot !== null && !before.pulls.some(pull => pull.number === read.target.number))
  let ledger = before

  for (const { target, snapshot } of reads) {
    if (snapshot !== null) ledger = observe(ledger, target.number, snapshot, now)
  }

  if (started.length > 0) $.ui.toast(`Watching PR ${started.map(read => `#${read.target.number}`).join(', ')}`)

  return ledger
}

function describe(event: WatchEvent): string {
  switch (event.kind) {
    case 'activity':
      return `${event.items.length} new comment${event.items.length === 1 ? '' : 's'} or review${event.items.length === 1 ? '' : 's'}`
    case 'ci':
      return `CI ${event.state} on ${event.commit.slice(0, 8)}`
    case 'ended':
      return `the pull request was ${event.state}`
  }
}

function wakeText(request: WatchRequest, ledger: Ledger, paths: WatchPaths): string {
  const fresh = ledger.events.filter(event => event.seq > request.handledThrough)
  const news = request.pulls.flatMap(target => {
    const mine = fresh.filter(event => event.number === target.number)

    return mine.length === 0 ? [] : [`PR #${target.number} (${target.branch}): ${mine.map(describe).join('; ')}`]
  })

  return [
    `News on watched pull requests. ${news.join('. ')}.`,
    `Run one workflow:watch-pr tick. The events are in ${paths.ledger};`,
    `handle every event with seq above ${request.handledThrough}, then set handledThrough to ${ledger.seq} in ${paths.request}.`,
  ].join(' ')
}

function readPending(raw: unknown): PendingItem | null {
  const item = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null

  if (item === null || !Number.isInteger(item.number)) return null

  return {
    number: item.number as number,
    kind: typeof item.kind === 'string' ? item.kind : 'item',
    summary: typeof item.summary === 'string' ? item.summary : '',
    draft: typeof item.draft === 'string' ? item.draft : null,
    files: Array.isArray(item.files) ? item.files.filter(file => typeof file === 'string') : [],
  }
}

function show(request: WatchRequest, ledger: Ledger) {
  board.watch = {
    pulls: request.pulls.map(target => {
      const pull = ledger.pulls.find(one => one.number === target.number)

      return {
        number: target.number,
        branch: target.branch,
        state: pull?.state ?? 'open',
        ci: pull?.ci ?? null,
        unhandled: ledger.events.filter(event => event.number === target.number && event.seq > request.handledThrough).length,
        problem: failures.get(target.number)?.problem ?? null,
      }
    }),
    pending: request.pending.length,
    items: request.pending.map(readPending).filter(item => item !== null),
  }
}

async function stop($: EngineInterface, paths: WatchPaths) {
  if (board.watch === null) return

  board.watch = null
  await removeLedger($, paths.ledger)
  repaint($)
}

async function tick($: EngineInterface) {
  const now = Date.now()
  const paths = await watchPaths($)
  const request = await readRequest($, paths.request)
  const stored = request === null ? null : await readLedger($, paths.ledger)

  if (request === null) return stop($, paths)

  const numbers = request.pulls.map(target => target.number)
  const read = await poll($, request, keepOnly(stored ?? emptyLedger(request.handledThrough), numbers), now)
  const isWaking = read.seq > request.handledThrough && read.seq > read.wokeThrough
  const ledger = isWaking ? { ...read, wokeThrough: read.seq } : read

  for (const number of failures.keys()) {
    if (!numbers.includes(number)) failures.delete(number)
  }

  if (ledger !== stored) await writeLedger($, paths.ledger, ledger)

  show(request, ledger)
  repaint($)

  if (isWaking) void $.prompt.submit({ text: wakeText(request, ledger, paths) }).catch(() => undefined)
}

export function syncWatch($: EngineInterface): Promise<void> {
  inFlight ??= tick($).finally(() => {
    inFlight = null
  })

  return inFlight
}
