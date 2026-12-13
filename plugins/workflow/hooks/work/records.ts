import type { EngineInterface } from 'claude-code'

import type { Decision } from './decisions'
import { readDecisions } from './decisions'
import { capture, captureLine, isRecord, parseJson, readJson, recordsDir } from './record-files'
import { untrackedFreshness } from './untracked'

/** How one rule or tool finding of a review came out. */
export type ResultStatus = 'fail' | 'manual' | 'pass' | 'not-checked' | 'not-applicable'

/** One line of a review: a rule or tool finding and where it points. `fix` is the unified-diff hunk that mends it, empty when there is none; a `review.json` written before it existed reads as empty. `isFixLong` says a fix was left out for its length, so `fix` is empty though there was one. */
export type ReviewResult = {
  id: string
  by: string
  status: ResultStatus
  file: string | null
  line: number | null
  summary: string
  text: string
  fix: string
  isFixLong: boolean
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

/** How a review result that did not pass came out: what a gate row is opened from. */
export type FindingStatus = Exclude<ResultStatus, 'pass' | 'not-applicable'>

/** What became of a gate row: still open, waiting on the person, fixed (incorporated on plans), deferred or rejected. */
export type Disposition = 'needs-decision' | 'fixed' | 'incorporated' | 'deferred' | 'rejected' | 'open'

/** What the verifying review found of a fixed or incorporated row. */
export type Verification = 'resolved' | 'partially-resolved' | 'not-addressed'

/** One finding of a gate's ledger and what became of it. */
export type GateRow = {
  id: string
  rule: string | null
  file: string | null
  line: number | null
  /** How the review reported the finding; null on rows an older skill wrote. */
  status: FindingStatus | null
  finding: string
  disposition: Disposition
  reason: string
  verification: Verification | null
}

/** The last `workflow:review-gate` of a worktree, as `gate.json` records it. */
export type GateRecord = {
  head: string
  fingerprint: string
  /** The git tree of the files the gate reviewed; null when git could not write it, or on a gate written before trees were stamped. */
  tree: string | null
  at: string
  kind: 'code' | 'plan'
  issue: string | null
  state: GateState
  rows: GateRow[]
}

/** Whether a record still describes the worktree: the same commit and the same uncommitted change. */
export type Freshness = 'current' | 'stale' | 'unknown'

/** A `gate.json` as read: the gate it holds, null when it holds none, and the SHA-256 of its text, which tells whether the gate tool wrote it. */
export type ReadGate = { gate: GateRecord | null; digest: string }

/** A worktree's review and gate records, each with whether it is still current, and the person's decisions on them; the gate carries the digest of its file. */
export type Records = {
  review: (ReviewRecord & { freshness: Freshness }) | null
  gate: (GateRecord & { freshness: Freshness; digest: string }) | null
  decisions: Decision[]
}

export const STATUSES: readonly ResultStatus[] = ['fail', 'manual', 'pass', 'not-checked', 'not-applicable']
export const FINDING_STATUSES: readonly FindingStatus[] = ['fail', 'manual', 'not-checked']

/** The version of `review.json` and `gate.json` as written now: version 2 adds the `open` disposition and the `not-applicable` status, which a version 1 mod would misread. */
export const RECORD_VERSION = 2

/** Whether a `review.json` or `gate.json` is of a version this mod reads: the one it writes and version 1, which it still reads as it always did. */
export function isReadableVersion(version: unknown): boolean {
  return version === 1 || version === RECORD_VERSION
}

/** Whether a result status is one a gate has to account for: neither `pass` nor `not-applicable`. */
export function isFindingStatus(status: ResultStatus): status is FindingStatus {
  return FINDING_STATUSES.some(candidate => candidate === status)
}

export const DISPOSITIONS: readonly Disposition[] = ['fixed', 'incorporated', 'deferred', 'rejected', 'needs-decision', 'open']
export const VERIFICATIONS: readonly Verification[] = ['resolved', 'partially-resolved', 'not-addressed']
const VERDICTS: readonly ReviewRecord['verdict'][] = ['clear', 'failing', 'empty']
const GATE_STATES: readonly GateState[] = ['ledger', 'fixing', 'verifying', 'pass', 'blocked']

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null
}

/** The most lines a fix may have; a longer one is left out, as is one over `MAX_FIX_CHARACTERS`. */
export const MAX_FIX_LINES = 20
/** The most characters a fix may have. */
export const MAX_FIX_CHARACTERS = 4000

/** Whether a fix is longer than a card shows: over `MAX_FIX_LINES` lines or `MAX_FIX_CHARACTERS` characters. */
export function isTooLong({ fix }: Pick<ReviewResult, 'fix'>): boolean {
  return fix.length > MAX_FIX_CHARACTERS || fix.replace(/\n$/, '').split('\n').length > MAX_FIX_LINES
}

/** How many lines of a review have a status. */
export function countOf(results: readonly ReviewResult[], status: ResultStatus): number {
  return results.filter(result => result.status === status).length
}

/** A line of a review as it is stored, its fix whole whatever its length; null when it is no line of a review. */
export function readWholeResult(raw: unknown): ReviewResult | null {
  const status = isRecord(raw) ? oneOf(raw.status, STATUSES) : null

  if (!isRecord(raw) || status === null || typeof raw.id !== 'string') return null

  return {
    id: raw.id,
    by: text(raw.by),
    status,
    file: typeof raw.file === 'string' ? raw.file : null,
    line: Number.isInteger(raw.line) ? (raw.line as number) : null,
    summary: text(raw.summary),
    text: text(raw.text),
    fix: text(raw.fix),
    isFixLong: raw.isFixLong === true,
  }
}

/** A line of a review as the mod draws it: a fix over the limits is left out and marked by `isFixLong`, so no drawing holds it; null when it is no line of a review. */
export function readResult(raw: unknown): ReviewResult | null {
  const whole = readWholeResult(raw)

  return whole !== null && isTooLong(whole) ? { ...whole, fix: '', isFixLong: true } : whole
}

export function parseReview(raw: unknown): ReviewRecord | null {
  const verdict = isRecord(raw) ? oneOf(raw.verdict, VERDICTS) : null

  if (!isRecord(raw) || verdict === null || !isReadableVersion(raw.version)) return null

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

/** One row of `gate.json`: an unknown disposition reads as needs-decision and an unknown verification as null, so a gate an older skill wrote still reads. */
function readRow(raw: unknown): GateRow | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null

  return {
    id: raw.id,
    rule: typeof raw.rule === 'string' ? raw.rule : null,
    file: typeof raw.file === 'string' ? raw.file : null,
    line: Number.isInteger(raw.line) ? (raw.line as number) : null,
    status: oneOf(raw.status, FINDING_STATUSES),
    finding: text(raw.finding),
    disposition: oneOf(raw.disposition, DISPOSITIONS) ?? 'needs-decision',
    reason: text(raw.reason),
    verification: oneOf(raw.verification, VERIFICATIONS),
  }
}

export function parseGate(raw: unknown): GateRecord | null {
  const state = isRecord(raw) ? oneOf(raw.state, GATE_STATES) : null

  if (!isRecord(raw) || state === null || !isReadableVersion(raw.version)) return null

  return {
    head: text(raw.head),
    fingerprint: text(raw.fingerprint),
    tree: typeof raw.tree === 'string' && raw.tree !== '' ? raw.tree : null,
    at: text(raw.at),
    kind: raw.kind === 'plan' ? 'plan' : 'code',
    issue: typeof raw.issue === 'string' ? raw.issue : null,
    state,
    rows: Array.isArray(raw.rows) ? raw.rows.map(readRow).filter(row => row !== null) : [],
  }
}

/** The SHA-256 of a text, as lowercase hex. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Reads a `gate.json` and the digest of its text; null when it is missing or cannot be read, which a reader treats as no gate. */
export async function readGate($: EngineInterface, path: string): Promise<ReadGate | null> {
  const text = await $.fs.read(path).catch(() => null)

  return text === null ? null : { gate: parseGate(parseJson(text)), digest: await sha256Hex(text) }
}

/** Pathspecs that keep `.tasks/`, where the mod writes its questions files and the skills their records, out of the fingerprint, even before `info/exclude` has it. */
export const FINGERPRINT_PATHS = ['--', '.', ':(exclude).tasks/']

/** The worktree's fingerprint as `records.md` defines it: SHA-256 of the binary diff against HEAD followed by the untracked file list, both without `.tasks/`. */
export async function fingerprint($: EngineInterface, worktree: string): Promise<string | null> {
  const diff = await capture($, ['git', 'diff', 'HEAD', '--binary', ...FINGERPRINT_PATHS], worktree)
  const untracked = await capture($, ['git', 'ls-files', '--others', '--exclude-standard', ...FINGERPRINT_PATHS], worktree)

  if (diff === null || untracked === null) return null

  return sha256Hex(diff + untracked)
}

function freshnessOf(record: { head: string; fingerprint: string }, head: string | null, print: string | null): Freshness {
  if (head === null || record.head !== head) return head === null ? 'unknown' : 'stale'

  if (print === null) return 'unknown'

  return record.fingerprint === print ? 'current' : 'stale'
}

/** A gate's freshness: as `freshnessOf`, but a gate stamped with a tree also stays current once the reviewed files are committed, that is while the worktree is clean (`print` is `cleanPrint`) and `headTree` is the stamped tree. */
export function gateFreshness(
  gate: Pick<GateRecord, 'head' | 'fingerprint' | 'tree'>,
  head: string | null,
  print: string | null,
  headTree: string | null,
  cleanPrint: string,
): Freshness {
  if (gate.tree === null || head === null || gate.head === head) return freshnessOf(gate, head, print)

  if (print === null || headTree === null) return 'unknown'

  return print === cleanPrint && headTree === gate.tree ? 'current' : 'stale'
}

/** Reads a worktree's review and gate records and checks each against the worktree as it is now. */
export async function readRecords($: EngineInterface, worktree: string, branch: string | null, head: string | null): Promise<Records> {
  const dir = recordsDir(worktree, branch)
  const review = parseReview(await readJson($, `${dir}/review.json`))
  const read = await readGate($, `${dir}/gate.json`)
  const gate = read?.gate ?? null
  const isMoved = gate !== null && gate.tree !== null && head !== null && gate.head !== head
  const needsPrint = isMoved || [review, gate].some(record => record !== null && record.head === head)
  const print = needsPrint ? await fingerprint($, worktree) : null
  const headTree = isMoved ? await captureLine($, ['git', 'rev-parse', 'HEAD^{tree}'], worktree) : null
  const cleanPrint = await sha256Hex('')
  const gateStanding = gate === null ? null : gateFreshness(gate, head, print, headTree, cleanPrint)
  const isUntrackedToCheck = gate !== null && gate.tree !== null && gate.head === head && gateStanding === 'current' && print !== cleanPrint

  return {
    review: review === null ? null : { ...review, freshness: freshnessOf(review, head, print) },
    gate: gate === null || read === null ? null : { ...gate, freshness: isUntrackedToCheck && gate.tree !== null ? await untrackedFreshness($, worktree, gate.tree, FINGERPRINT_PATHS) : (gateStanding ?? 'unknown'), digest: read.digest },
    decisions: await readDecisions($, worktree, branch),
  }
}
