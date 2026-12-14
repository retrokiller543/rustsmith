import type { EngineInterface } from 'claude-code'

import { isRecord } from '../record-files'
import { sha256Hex } from '../records'
import { cleanLine, cleanText, webUrl } from './clean'
import type { Activity, DoneItem, Ledger, PendingItem, PullLedger, WatchEvent, WatchRequest, WatchTarget } from './model'
import { requireVersion, UnreadableError } from './version'

const DIR = 'workflow-watch'
const LEDGER_SUFFIX = '.events.json'

/** The version of the request file this code reads; one without a version is the first. The forge plugin's `grants/book.ts` reads the same file and holds the same number. */
const REQUEST_VERSION = 1
/** The version the events file is written in; one without a version is older and is filled in. */
const LEDGER_VERSION = 1

/** Where this session's watch request and the watcher's ledger are kept. */
export type WatchPaths = { request: string; ledger: string }

/** Claude Code's configuration directory, which every session that shares the mod's store shares too. */
export async function configDir($: EngineInterface): Promise<string> {
  const configured = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = await $.env.get('HOME')

  return configured ?? `${home ?? ''}/.claude`
}

export async function watchPaths($: EngineInterface): Promise<WatchPaths> {
  const stem = `${await configDir($)}/${DIR}/${await $.session.id()}`

  return { request: `${stem}.json`, ledger: `${stem}${LEDGER_SUFFIX}` }
}

function unreadableRequest(path: string): UnreadableError {
  return new UnreadableError(path, 'The watch request', 'Repair it')
}

function unreadableLedger(path: string): UnreadableError {
  return new UnreadableError(path, 'The events file of the watch', 'Repair it, or delete it to start over')
}

/** The JSON object a file holds; null only when there is no file. Any other failure rejects with the error of `unreadable`, so a file that is half written is never taken for a missing one. */
async function readObject($: EngineInterface, path: string, unreadable: (path: string) => UnreadableError): Promise<Record<string, unknown> | null> {
  let raw: unknown

  try {
    if (!(await $.fs.exists(path))) return null

    raw = JSON.parse(await $.fs.read(path))
  } catch {
    throw unreadable(path)
  }

  if (!isRecord(raw)) throw unreadable(path)

  return raw
}

function readTarget(raw: unknown): WatchTarget | null {
  if (!isRecord(raw) || !Number.isInteger(raw.number) || typeof raw.branch !== 'string') return null

  return {
    number: raw.number as number,
    branch: raw.branch,
    worktree: typeof raw.worktree === 'string' ? raw.worktree : '',
    repo: typeof raw.repo === 'string' ? raw.repo : '',
  }
}

function lineOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? cleanLine(String(value)) : ''
}

/** One entry of what was done without asking; null only when it has no number or no summary, since the person has to see the rest. */
function readDone(raw: unknown): DoneItem | null {
  if (!isRecord(raw) || !Number.isInteger(raw.number) || lineOf(raw.summary) === '') return null

  const kind = raw.kind === 'fix' || raw.kind === 'reply' ? raw.kind : 'done'

  return { number: raw.number as number, kind, summary: lineOf(raw.summary), url: webUrl(raw.url), at: lineOf(raw.at) }
}

/** One entry of what waits for the person, its texts clean so that the tab can draw them; null without a number. */
async function readPending(raw: unknown): Promise<PendingItem | null> {
  if (!isRecord(raw) || !Number.isInteger(raw.number)) return null

  return {
    number: raw.number as number,
    id: lineOf(raw.id) || null,
    kind: lineOf(raw.kind) || 'item',
    summary: lineOf(raw.summary),
    draft: typeof raw.draft === 'string' ? cleanText(raw.draft) : null,
    files: Array.isArray(raw.files) ? raw.files.map(lineOf).filter(file => file !== '') : [],
    digest: await sha256Hex(JSON.stringify([raw.number, raw.id, raw.kind, raw.summary, raw.draft, raw.files])),
  }
}

/** Reads the request: a `pulls` list, or the single pull request's fields at the top level; null when there is no file or its list is empty. Rejects with a `StoredProblem` when it cannot be read, holds an entry without a number or branch, or is of a version this one does not know. */
export async function readRequest($: EngineInterface, path: string): Promise<WatchRequest | null> {
  const raw = await readObject($, path, unreadableRequest)

  if (raw === null) return null

  requireVersion(raw.version, REQUEST_VERSION, 'The watch request is')

  const listed = Array.isArray(raw.pulls) ? raw.pulls.map(readTarget) : [readTarget(raw)]
  const pulls = listed.filter(target => target !== null)

  if (pulls.length < listed.length) throw unreadableRequest(path)

  const unique = pulls.filter((target, index) => pulls.findIndex(other => other.number === target.number) === index)

  if (unique.length === 0) return null

  return {
    pulls: unique,
    handledThrough: typeof raw.handledThrough === 'number' ? raw.handledThrough : 0,
    pending: await Promise.all(Array.isArray(raw.pending) ? raw.pending.map(readPending) : []),
    done: Array.isArray(raw.done) ? raw.done.map(readDone).filter(item => item !== null) : [],
  }
}

function upgradeActivity(item: Activity): Activity {
  return { ...item, isBot: item.isBot ?? false, access: item.access ?? 'unknown', thread: item.thread ?? null }
}

function upgradeEvent(event: WatchEvent): WatchEvent {
  if (event.kind === 'activity') return { ...event, items: event.items.map(upgradeActivity) }

  return event.kind === 'ci' ? { ...event, failing: event.failing ?? [] } : event
}

function upgradePull(pull: PullLedger): PullLedger {
  return {
    ...pull,
    failing: pull.failing ?? null,
    isConflicted: pull.isConflicted ?? null,
    base: pull.base ?? '',
    baseCommit: pull.baseCommit ?? '',
    openBotThreads: pull.openBotThreads ?? null,
  }
}

/** Gives a ledger from before versions, conflicts, bases, bots, write access and failing checks were recorded those fields as unknown. */
export function upgradeLedger(ledger: Ledger): Ledger {
  return { ...ledger, pulls: ledger.pulls.map(upgradePull), events: ledger.events.map(upgradeEvent) }
}

/** Reads the watcher's own record; null when there is none, or only one from before it held several pull requests. Rejects with a `StoredProblem` when it cannot be read or is of a version this one does not know, which an overwrite would lose. */
export async function readLedger($: EngineInterface, path: string): Promise<Ledger | null> {
  const raw = await readObject($, path, unreadableLedger)

  if (raw === null) return null

  requireVersion(raw.version, LEDGER_VERSION, 'The events file of the watch is')

  const isOfOnePull = raw.pulls === undefined && Number.isInteger(raw.number)

  if (isOfOnePull) return null

  if (typeof raw.seq !== 'number' || !Array.isArray(raw.pulls) || !Array.isArray(raw.events)) throw unreadableLedger(path)

  return upgradeLedger(raw as Ledger)
}

export async function writeLedger($: EngineInterface, path: string, ledger: Ledger) {
  await $.fs.write(path, `${JSON.stringify({ ...ledger, version: LEDGER_VERSION }, null, 2)}\n`)
}

export async function removeLedger($: EngineInterface, path: string) {
  await $.fs.remove(path).catch(() => undefined)
}
