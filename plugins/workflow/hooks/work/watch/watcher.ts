import type { EngineInterface } from 'claude-code'

import { CliError } from '../cli'
import { reachHost, readOrigin } from '../forge'
import type { Origin } from '../origin'
import { parseRepo } from '../origin'
import { board, repaint } from '../state'
import type { WatchPaths } from './files'
import { readLedger, readRequest, removeLedger, watchPaths, writeLedger } from './files'
import { readForgejoSnapshot } from './forgejo'
import { readGitHubSnapshot } from './github'
import type { Ledger, Snapshot, WatchEvent, WatchRequest } from './model'
import { advance, baseline, isEnded } from './model'

const BUSY_EVERY_MS = 60_000
const QUIET_EVERY_MS = 180_000
const RETRY_EVERY_MS = 60_000

/** The outcome of one forge read: a new ledger, or why there is none. */
type Polled = { ledger: Ledger | null; problem: string | null }

let inFlight: Promise<void> | null = null
let isForced = false
let failedAt = 0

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
async function originOf($: EngineInterface, request: WatchRequest): Promise<Origin> {
  const named = parseRepo(request.repo)
  const root = request.worktree === '' ? guessRoot(request.branch) : request.worktree
  const isNamed = request.worktree === '' && request.repo !== ''

  if (isNamed && named === null) throw new CliError('watch', `cannot read repo "${request.repo}"; write it as host/owner/repo`)

  if (isNamed && named !== null) return named

  if (root === null) throw new CliError('watch', 'no repository found; set worktree or repo in the request')

  const origin = await readOrigin($, root)

  if (origin === null) throw new CliError('watch', `no origin remote in ${root}`)

  return origin
}

async function readSnapshot($: EngineInterface, request: WatchRequest): Promise<Snapshot> {
  const origin = await originOf($, request)
  const forge = await reachHost($, origin.host)

  if (forge === null) throw new CliError('watch', `${origin.host}: no gh or tea login for this host`)

  if (forge.kind === 'github') return readGitHubSnapshot($, origin, request.number)

  return readForgejoSnapshot($, origin, forge.login, request.number)
}

function isDue(ledger: Ledger | null, now: number): boolean {
  const every = ledger?.ci === 'running' ? BUSY_EVERY_MS : QUIET_EVERY_MS

  if (now - failedAt < RETRY_EVERY_MS) return false

  if (ledger === null || isForced) return true

  return !isEnded(ledger.state) && now - ledger.checkedAt >= every
}

async function poll($: EngineInterface, request: WatchRequest, before: Ledger | null, now: number): Promise<Polled> {
  isForced = false

  try {
    const snapshot = await readSnapshot($, request)

    failedAt = 0

    if (before !== null) return { ledger: advance(before, snapshot, now), problem: null }

    $.ui.toast(`Watching PR #${request.number}`)

    return { ledger: baseline(request.number, snapshot, now), problem: null }
  } catch (error) {
    failedAt = now

    return { ledger: before, problem: error instanceof CliError ? error.message : 'forge read failed' }
  }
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
  const fresh = ledger.events.filter(event => event.seq > (request.handledThrough ?? 0))

  return [
    `PR #${request.number} (${request.branch}) has news: ${fresh.map(describe).join('; ')}.`,
    `Run one workflow:watch-pr tick. The events are in ${paths.ledger};`,
    `handle every event with seq above ${request.handledThrough ?? 0}, then set handledThrough to ${ledger.seq} in ${paths.request}.`,
  ].join(' ')
}

function show(request: WatchRequest, ledger: Ledger | null, problem: string | null) {
  board.watch = {
    number: request.number,
    branch: request.branch,
    state: ledger?.state ?? 'open',
    ci: ledger?.ci ?? null,
    unhandled: ledger?.events.filter(event => event.seq > (request.handledThrough ?? 0)).length ?? 0,
    pending: request.pending?.length ?? 0,
    problem,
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
  const before = request === null ? null : await readLedger($, paths.ledger, request.number)

  if (request === null) return stop($, paths)

  const polled = isDue(before, now) ? await poll($, request, before, now) : { ledger: before, problem: board.watch?.problem ?? null }
  const isWaking = polled.ledger !== null && polled.ledger.seq > (request.handledThrough ?? 0) && polled.ledger.seq > polled.ledger.wokeThrough
  const ledger = isWaking && polled.ledger !== null ? { ...polled.ledger, wokeThrough: polled.ledger.seq } : polled.ledger

  if (ledger !== null && ledger !== before) await writeLedger($, paths.ledger, ledger)

  show(request, ledger, polled.problem)
  repaint($)

  if (isWaking && ledger !== null) void $.prompt.submit({ text: wakeText(request, ledger, paths) }).catch(() => undefined)
}

export function syncWatch($: EngineInterface): Promise<void> {
  inFlight ??= tick($).finally(() => {
    inFlight = null
  })

  return inFlight
}
