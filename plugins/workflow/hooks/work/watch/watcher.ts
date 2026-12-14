import type { EngineInterface } from 'claude-code'

import { CliError } from '../cli'
import { reachHost, readOrigin } from '../forge'
import { pruneSeen } from '../inbox/seen'
import type { Origin } from '../origin'
import { originName, parseRepo } from '../origin'
import { board, repaint } from '../state'
import { cleanLine } from './clean'
import type { WatchPaths } from './files'
import { readLedger, readRequest, removeLedger, watchPaths, writeLedger } from './files'
import { forgejoReader } from './forgejo'
import { gitHubReader } from './github'
import type { Ledger, PullLedger, Snapshot, WatchRequest, WatchTarget } from './model'
import { doneKey, emptyLedger, isEnded, keepOnly, observe } from './model'
import { orProblem, StoredProblem } from './version'
import { wakeText } from './wake'

/** How often each open pull request's head (state, commit, CI) is read: one call on GitHub, two on Forgejo. */
const CHECK_EVERY_MS = 30_000
/** How long comments and reviews, and on GitHub the newest commit of the base, may go unread while the forge reports no change. */
const READ_EVERY_MS = 600_000
const RETRY_EVERY_MS = 60_000

/** Why the last read of a pull request failed, and when. */
type Failure = { at: number; problem: string }

/** A watched pull request with the repository it is in, or why that could not be told. */
type Located = { target: WatchTarget; origin: Origin | Error }

/** A wake-up that was submitted: the number of the last event it tells of, and whether the engine took it. */
type Wake = { through: number; isAccepted: boolean }

/** The last failed read of each watched pull request, by its number; cleared by a good read. */
const failures = new Map<number, Failure>()
/** The wake-up of each watch, by the path of its events file: from its submit until the events file says that it was accepted, or until the engine refuses it. */
const wakes = new Map<string, Wake>()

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

async function locate($: EngineInterface, target: WatchTarget): Promise<Located> {
  const origin = await originOf($, target).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))))

  return { target, origin }
}

/** The branches of the other watched pull requests of the same repository: new commits on one of them move the base of a pull request stacked on it. */
function branchesBeside({ target, origin }: Located, located: readonly Located[]): string[] {
  if (origin instanceof Error) return []

  const repo = originName(origin).toLowerCase()
  const isBeside = (other: Located) =>
    other.target.number !== target.number && !(other.origin instanceof Error) && originName(other.origin).toLowerCase() === repo

  return located.filter(isBeside).map(other => other.target.branch)
}

/** Reads a pull request's head, and its activity only when the forge says it changed or the last read of that is old. */
async function readSnapshot(
  $: EngineInterface,
  { target, origin }: Located,
  before: PullLedger | undefined,
  now: number,
): Promise<Snapshot> {
  if (origin instanceof Error) throw origin

  const forge = await reachHost($, origin.host)

  if (forge === null) throw new CliError('watch', `${origin.host}: no gh or tea login for this host`)

  const reader = forge.kind === 'github' ? gitHubReader($, origin) : forgejoReader($, origin, forge.login)
  const head = await reader.head(target.number)
  const isChanged = before === undefined || head.updatedAt === '' || head.updatedAt !== before.updatedAt
  const isOld = now - (before?.readAt ?? 0) >= READ_EVERY_MS
  const isNew = (id: string) => before !== undefined && !before.seen.includes(id)

  return { ...head, ...(isChanged || isOld ? await reader.activity(target.number, isNew) : { activity: null }) }
}

function isDue(pull: PullLedger | undefined, failure: Failure | undefined, now: number): boolean {
  if (failure !== undefined && now - failure.at < RETRY_EVERY_MS) return false

  if (pull === undefined || isForced) return true

  return !isEnded(pull.state) && now - pull.checkedAt >= CHECK_EVERY_MS
}

async function readOne($: EngineInterface, located: Located, before: PullLedger | undefined, now: number): Promise<Snapshot | null> {
  const { number } = located.target

  try {
    const snapshot = await readSnapshot($, located, before, now)

    failures.delete(number)

    return snapshot
  } catch (error) {
    failures.set(number, { at: now, problem: error instanceof CliError ? error.message : 'forge read failed' })

    return null
  }
}

/** Reads every watched pull request that is due and folds what changed into the ledger. */
async function poll($: EngineInterface, request: WatchRequest, before: Ledger, now: number): Promise<Ledger> {
  const pullOf = (target: WatchTarget) => before.pulls.find(pull => pull.number === target.number)
  const due = request.pulls.filter(target => isDue(pullOf(target), failures.get(target.number), now))

  isForced = false

  const located = due.length === 0 ? [] : await Promise.all(request.pulls.map(target => locate($, target)))
  const reading = located
    .filter(({ target }) => due.includes(target))
    .map(async one => ({ one, snapshot: await readOne($, one, pullOf(one.target), now) }))
  const reads = await Promise.all(reading)
  const started = reads.filter(({ one, snapshot }) => snapshot !== null && pullOf(one.target) === undefined)
  let ledger = before

  for (const { one, snapshot } of reads) {
    if (snapshot !== null) ledger = observe(ledger, one.target.number, snapshot, now, branchesBeside(one, located))
  }

  if (started.length > 0) $.ui.toast(`Watching PR ${started.map(({ one }) => `#${one.target.number}`).join(', ')}`)

  return ledger
}

function problemOf(number: number): string | null {
  const failure = failures.get(number)

  return failure === undefined ? null : cleanLine(failure.problem)
}

function show(request: WatchRequest, ledger: Ledger, problems: string[]) {
  board.watch = {
    pulls: request.pulls.map(target => {
      const pull = ledger.pulls.find(one => one.number === target.number)

      return {
        number: target.number,
        branch: cleanLine(target.branch),
        worktree: target.worktree,
        state: pull?.state ?? 'open',
        ci: pull?.ci ?? null,
        openBotThreads: pull?.openBotThreads ?? null,
        isConflicted: pull?.isConflicted ?? null,
        unhandled: ledger.events.filter(event => event.number === target.number && event.seq > request.handledThrough).length,
        problem: problemOf(target.number),
      }
    }),
    pending: request.pending.length,
    items: request.pending.filter(item => item !== null),
    done: request.done,
    problems,
  }
}

/** Ends the watch and drops its record, unless that cannot be used, such as one a newer version of the plugin wrote. */
async function stop($: EngineInterface, paths: WatchPaths) {
  if (board.watch === null) return

  const ledger = await orProblem(readLedger($, paths.ledger))

  board.watch = null
  wakes.delete(paths.ledger)

  if (!(ledger instanceof StoredProblem)) await removeLedger($, paths.ledger)

  repaint($)
}

/** Shows that the request cannot be read, and touches nothing: not the request, the record, what was marked seen, or the forge. */
function showUnreadable($: EngineInterface, problem: string) {
  board.watch = { pulls: [], pending: 0, items: [], done: [], problems: [problem] }
  repaint($)
}

/**
 * Wakes the session. The wake-up stands in `wakes` while the engine decides, so no other is submitted meanwhile. A
 * refusal is no error: the engine lets no command submit a prompt, so a check that `/work` makes is refused, and the
 * next tick submits what is new by then. One that was accepted is kept in the events file by a tick right after; when
 * that fails, `wakes` still holds it for the one after that.
 */
async function submitWake($: EngineInterface, path: string, through: number, text: string) {
  const wake: Wake = { through, isAccepted: false }

  wakes.set(path, wake)

  const entered = await $.prompt.submit({ text }).catch(() => null)

  wake.isAccepted = entered !== null && entered.drop === undefined

  if (wake.isAccepted) {
    await inFlight
    await syncWatch($)
  } else if (wakes.get(path) === wake) {
    wakes.delete(path)
  }
}

/** Polls what is due, keeps the record and shows it, and wakes the session when something is new and no wake-up is on its way. */
async function advance($: EngineInterface, paths: WatchPaths, request: WatchRequest, stored: Ledger | null, problems: string[]) {
  const numbers = request.pulls.map(target => target.number)
  const read = await poll($, request, keepOnly(stored ?? emptyLedger(request.handledThrough), numbers), Date.now())
  const wake = wakes.get(paths.ledger)
  const isPending = wake !== undefined && !wake.isAccepted
  const ledger = wake === undefined || isPending ? read : { ...read, wokeThrough: Math.max(read.wokeThrough, wake.through) }

  for (const number of failures.keys()) {
    if (!numbers.includes(number)) failures.delete(number)
  }

  if (ledger !== stored) await writeLedger($, paths.ledger, ledger)

  show(request, ledger, problems)

  if (isPending) return

  wakes.delete(paths.ledger)

  if (ledger.seq > Math.max(request.handledThrough, ledger.wokeThrough)) {
    void submitWake($, paths.ledger, ledger.seq, wakeText(request, ledger, paths)).catch(() => undefined)
  }
}

async function tick($: EngineInterface) {
  const paths = await watchPaths($)
  const request = await orProblem(readRequest($, paths.request))

  if (request instanceof StoredProblem) return showUnreadable($, request.message)

  if (request === null) return stop($, paths)

  const pruned = await orProblem(pruneSeen($, request.done.map(doneKey)))
  const stored = await orProblem(readLedger($, paths.ledger))
  const problems = [pruned, stored].flatMap(result => (result instanceof StoredProblem ? [result.message] : []))

  if (stored instanceof StoredProblem) show(request, emptyLedger(request.handledThrough), problems)
  else await advance($, paths, request, stored, problems)

  repaint($)
}

export function syncWatch($: EngineInterface): Promise<void> {
  inFlight ??= tick($).finally(() => {
    inFlight = null
  })

  return inFlight
}
