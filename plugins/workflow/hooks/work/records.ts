import type { EngineInterface } from 'claude-code'

const RECORDS_DIR = '.tasks'
const DETACHED = 'detached'
const TIMEOUT_MS = 20_000

/** How one rule or tool finding of a review came out. */
export type ResultStatus = 'fail' | 'manual' | 'pass' | 'not-checked'

/** One line of a review: a rule or tool finding and where it points. */
export type ReviewResult = {
  id: string
  by: string
  status: ResultStatus
  file: string | null
  line: number | null
  text: string
}

/** The last `workflow:review` of a worktree, as `review.json` records it. */
export type ReviewRecord = {
  head: string
  fingerprint: string
  at: string
  scope: string
  verdict: 'clear' | 'failing' | 'empty'
  results: ReviewResult[]
  failedTools: string[]
}

/** Where a review gate stands. */
export type GateState = 'ledger' | 'fixing' | 'verifying' | 'pass' | 'blocked'

/** One finding of a gate's ledger and what became of it. */
export type GateRow = { id: string; finding: string; disposition: string; verification: string | null }

/** The last `workflow:review-gate` of a worktree, as `gate.json` records it. */
export type GateRecord = {
  head: string
  fingerprint: string
  at: string
  kind: 'code' | 'plan'
  issue: string | null
  state: GateState
  rows: GateRow[]
}

/** Whether a record still describes the worktree: the same commit and the same uncommitted change. */
export type Freshness = 'current' | 'stale' | 'unknown'

/** A worktree's review and gate records, each with whether it is still current. */
export type Records = {
  review: (ReviewRecord & { freshness: Freshness }) | null
  gate: (GateRecord & { freshness: Freshness }) | null
}

const STATUSES: readonly ResultStatus[] = ['fail', 'manual', 'pass', 'not-checked']
const VERDICTS: readonly ReviewRecord['verdict'][] = ['clear', 'failing', 'empty']
const GATE_STATES: readonly GateState[] = ['ledger', 'fixing', 'verifying', 'pass', 'blocked']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null
}

export function recordsDir(worktree: string, branch: string | null): string {
  return `${worktree}/${RECORDS_DIR}/${branch === null ? DETACHED : branch.replaceAll('/', '+')}`
}

function readResult(raw: unknown): ReviewResult | null {
  const status = isRecord(raw) ? oneOf(raw.status, STATUSES) : null

  if (!isRecord(raw) || status === null || typeof raw.id !== 'string') return null

  return {
    id: raw.id,
    by: text(raw.by),
    status,
    file: typeof raw.file === 'string' ? raw.file : null,
    line: Number.isInteger(raw.line) ? (raw.line as number) : null,
    text: text(raw.text),
  }
}

export function parseReview(raw: unknown): ReviewRecord | null {
  const verdict = isRecord(raw) ? oneOf(raw.verdict, VERDICTS) : null

  if (!isRecord(raw) || verdict === null || raw.version !== 1) return null

  const results = Array.isArray(raw.results) ? raw.results.map(readResult).filter(result => result !== null) : []
  const tools = Array.isArray(raw.tools) ? raw.tools.filter(isRecord) : []

  return {
    head: text(raw.head),
    fingerprint: text(raw.fingerprint),
    at: text(raw.at),
    scope: text(raw.scope),
    verdict,
    results,
    failedTools: tools.filter(tool => tool.status === 'failed-to-run').map(tool => text(tool.name)),
  }
}

function readRow(raw: unknown): GateRow | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null

  return {
    id: raw.id,
    finding: text(raw.finding),
    disposition: text(raw.disposition),
    verification: typeof raw.verification === 'string' ? raw.verification : null,
  }
}

export function parseGate(raw: unknown): GateRecord | null {
  const state = isRecord(raw) ? oneOf(raw.state, GATE_STATES) : null

  if (!isRecord(raw) || state === null || raw.version !== 1) return null

  return {
    head: text(raw.head),
    fingerprint: text(raw.fingerprint),
    at: text(raw.at),
    kind: raw.kind === 'plan' ? 'plan' : 'code',
    issue: typeof raw.issue === 'string' ? raw.issue : null,
    state,
    rows: Array.isArray(raw.rows) ? raw.rows.map(readRow).filter(row => row !== null) : [],
  }
}

async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path)) as unknown
  } catch {
    return null
  }
}

async function capture($: EngineInterface, argv: readonly string[], cwd: string): Promise<string | null> {
  try {
    const run = await $.process.run(argv, { cwd, timeoutMs: TIMEOUT_MS })

    return run.exitCode === 0 && !run.isStdoutTruncated ? run.stdout : null
  } catch {
    return null
  }
}

/** The worktree's fingerprint as `records.md` defines it: SHA-256 of the binary diff against HEAD followed by the untracked file list. */
export async function fingerprint($: EngineInterface, worktree: string): Promise<string | null> {
  const diff = await capture($, ['git', 'diff', 'HEAD', '--binary'], worktree)
  const untracked = await capture($, ['git', 'ls-files', '--others', '--exclude-standard'], worktree)

  if (diff === null || untracked === null) return null

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(diff + untracked))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function freshnessOf(record: { head: string; fingerprint: string }, head: string | null, print: string | null): Freshness {
  if (head === null || record.head !== head) return head === null ? 'unknown' : 'stale'

  if (print === null) return 'unknown'

  return record.fingerprint === print ? 'current' : 'stale'
}

/** Reads a worktree's review and gate records and checks each against the worktree as it is now. */
export async function readRecords($: EngineInterface, worktree: string, branch: string | null, head: string | null): Promise<Records> {
  const dir = recordsDir(worktree, branch)
  const review = parseReview(await readJson($, `${dir}/review.json`))
  const gate = parseGate(await readJson($, `${dir}/gate.json`))
  const needsPrint = [review, gate].some(record => record !== null && record.head === head)
  const print = needsPrint ? await fingerprint($, worktree) : null

  return {
    review: review === null ? null : { ...review, freshness: freshnessOf(review, head, print) },
    gate: gate === null ? null : { ...gate, freshness: freshnessOf(gate, head, print) },
  }
}
