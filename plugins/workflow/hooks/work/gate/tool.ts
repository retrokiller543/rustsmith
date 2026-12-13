import type { EngineInterface } from 'claude-code'

import { gateAnswersIn, gateKey } from '../decisions'
import { messageOf } from '../errors'
import { readReviewFile, type ReviewFile } from '../findings/model'
import { branchOf, rootOf } from '../findings/report'
import { text } from '../inbox/questions'
import { refreshLocal } from '../local'
import { hasLineBreak } from '../one-line'
import { queue } from '../queue'
import { capture, foreignWorktree, headOf, readJson, recordsDir, recordText, writeRecordText, writeWhole } from '../record-files'
import { FINDING_STATUSES, fingerprint, isFindingStatus, RECORD_VERSION, readGate, sha256Hex, VERIFICATIONS, type GateRecord } from '../records'
import { checkoutAt } from '../state'
import { closeLedger, decide, startFixing } from './decide'
import { carryAnswers } from './carry'
import { GATE_RECORD, gateDigestIn, keepGateDigest } from './digest'
import { ledgerFileName, ledgerSummary, renderLedger } from './markdown'
import { choices, DECIDABLE, GATE_ACTIONS, isOpenGate, type GateAction, type GateFile, type GateFinding, type GateStep, type Verdict } from './model'
import { parseHunks, type Hunk } from './hunks'
import { findingsOf, openLedger } from './open'
import { reviewedTree } from './tree'
import { verify } from './verify'

export const GATE_TOOL = 'gate'
export const GATE_NAME = 'mcp__workflow__gate'

const REVIEW_RECORD = 'review.json'

export const GATE_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: [...GATE_ACTIONS], description: choices(GATE_ACTIONS) },
    worktree: { type: 'string', description: 'The worktree path, when it is not the current directory' },
    kind: { type: 'string', enum: ['code', 'plan'], description: 'open only: what is reviewed; code when left out' },
    issue: { type: 'string', description: 'open only: the issue the gate belongs to, on one line' },
    findings: {
      type: 'array',
      description: 'Plan gates only: the findings of the plan review, on open; on verify only the new ones',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: [...FINDING_STATUSES] },
          text: { type: 'string' },
        },
        required: ['status', 'text'],
      },
    },
    row: { type: 'string', description: 'decide only: the row id, such as F2' },
    disposition: { type: 'string', enum: [...DECIDABLE], description: 'decide only' },
    reason: { type: 'string', description: 'decide only: required for deferred and rejected, except on a row the person answered, whose answer is the reason when left out' },
    verdicts: {
      type: 'array',
      description: 'verify only: a verification for each row that has no rule',
      items: {
        type: 'object',
        properties: {
          row: { type: 'string' },
          verification: { type: 'string', enum: [...VERIFICATIONS] },
        },
        required: ['row', 'verification'],
      },
    },
  },
  required: ['action'],
}

/** What a gate call answers: the summary to show, or why it was refused. */
export type GateReply = { ok: true; text: string } | { ok: false; reason: string }

/** The worktree a gate call works on, the main worktree of its repository, and what it looks like now: its HEAD commit and fingerprint. */
type Where = { worktree: string; repo: string; branch: string | null; head: string; print: string }

const serially = queue()

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null) : []
}

/** The findings of a plan review as given, or why they cannot be read. */
function planFindings(value: unknown): GateFinding[] | string {
  const found: GateFinding[] = []

  for (const [index, item] of list(value).entries()) {
    const status = FINDING_STATUSES.find(candidate => candidate === item.status)
    const body = text(item.text)
    const id = text(item.id)

    if (status === undefined || body === '') return `findings[${index}] needs a status of ${choices(FINDING_STATUSES)} and a text.`

    found.push({ rule: null, file: null, line: null, status, text: id === '' ? body : `${id} ${body}` })
  }

  return found
}

function verdictsOf(value: unknown): Verdict[] {
  return list(value).map(item => ({ row: text(item.row), verification: text(item.verification) }))
}

/** The rules a code review passed or found not to apply, in any file; none for a plan gate, whose rows have no rule. */
function clearedRules(kind: GateRecord['kind'], review: ReviewFile | null): string[] {
  return kind === 'code' ? (review?.results ?? []).filter(result => !isFindingStatus(result.status)).map(result => result.id) : []
}

function isCurrent(review: ReviewFile | null, at: Where): review is ReviewFile {
  return review !== null && review.head === at.head && review.fingerprint === at.print
}

/**
 * Records the agent's disposition of a row, with the person's answers to rows that wait on them
 * read from the mod's own store, which only the Needs you tab writes. `decisions.json` is not
 * read: an agent can write it.
 */
async function decideRow($: EngineInterface, gate: GateRecord, input: Record<string, unknown>, at: Where): Promise<GateStep> {
  const choice = { row: text(input.row), disposition: text(input.disposition), reason: text(input.reason) }
  const answers = await gateAnswersIn($, at.repo, at.branch).catch((error: unknown) => new Error(`The person's answers could not be read: ${messageOf(error)}`))

  if (answers instanceof Error) return { ok: false, reason: answers.message }

  return decide(gate, choice, row => answers.get(gateKey(row.id, row.finding)) ?? null)
}

async function step($: EngineInterface, action: GateAction, input: Record<string, unknown>, at: Where, gate: GateRecord | null, hunks: ReadonlyMap<string, readonly Hunk[]> | null): Promise<GateStep> {
  const review = readReviewFile(await readJson($, `${recordsDir(at.worktree, at.branch)}/${REVIEW_RECORD}`))
  const kind = action === 'open' ? (text(input.kind) === 'plan' ? 'plan' : 'code') : (gate?.kind ?? 'code')
  const needsReview = kind === 'code' && (action === 'open' || action === 'verify' || action === 'close')
  const issue = text(input.issue)

  if (hasLineBreak(issue)) return { ok: false, reason: 'issue must be a single line, such as #42.' }

  if (action !== 'open' && gate === null) {
    return { ok: false, reason: `No gate is open in ${at.worktree}; call gate with action open first.` }
  }

  if (action === 'open' && gate !== null && isOpenGate(gate.state)) {
    return { ok: false, reason: `A gate is ${gate.state} in ${at.worktree}; close it first.` }
  }

  if (needsReview && !isCurrent(review, at)) {
    return {
      ok: false,
      reason: `There is no current review of ${at.worktree}: review.json is missing or older than the worktree. Run workflow:review, then call gate again.`,
    }
  }

  if (action === 'close' && kind === 'code' && (gate?.head !== at.head || gate.fingerprint !== at.print)) {
    return { ok: false, reason: 'The worktree changed since the last verify; run workflow:review and call verify again.' }
  }

  const found = kind === 'code' ? findingsOf(review?.results ?? []) : planFindings(input.findings)

  if (typeof found === 'string') return { ok: false, reason: found }

  if (action === 'open' || gate === null) return { ok: true, ledger: openLedger(kind, issue || null, found) }

  if (action === 'decide') return decideRow($, gate, input, at)

  if (action === 'fixing') return startFixing(gate)

  if (action === 'verify') return verify(gate, found, clearedRules(kind, review), verdictsOf(input.verdicts), hunks)

  if (kind === 'code' && isOpenGate(gate.state) && gate.rows.length === 0 && found.length > 0) {
    return { ok: false, reason: 'The review has findings this gate has no row for, reported after it was opened; call fixing, then verify.' }
  }

  return closeLedger(gate)
}

/**
 * The gate of a worktree as the gate tool wrote it: its `gate.json` counts only while its digest is
 * the one the mod keeps in its own store, which no agent can write. A file with another digest, or
 * with none kept, is refused for every action but `open`, which starts again over it.
 */
async function currentGate($: EngineInterface, action: GateAction, at: Where, dir: string): Promise<GateRecord | null | string> {
  const read = await readGate($, `${dir}/${GATE_RECORD}`)

  if (read === null) return null

  if (read.digest === (await gateDigestIn($, at.repo, at.branch))) return read.gate

  return action === 'open' ? null : `${GATE_RECORD} in ${dir} was not written by the gate tool; call gate with action open to start the gate again.`
}

/** How the lines of a gate's files moved since its last review: the hunks, or null with why it is not known. */
type Movement = { hunks: Map<string, Hunk[]> | null; note: string | null }

/** The movement of lines between the tree the gate last reviewed and the tree now. Unknown when the gate has no reviewed tree, the tree now could not be written, or git could not diff the two. */
async function movementSince($: EngineInterface, worktree: string, before: string | null, now: string | null): Promise<Movement> {
  const unknown = (why: string): Movement => ({ hunks: null, note: `Line movement could not be followed (${why}), so a row stays not-addressed while its rule still fails in its file.` })

  if (before === null) return unknown('the gate has no reviewed tree')

  if (now === null) return unknown('git could not write the tree of the worktree')

  if (before === now) return { hunks: new Map(), note: null }

  const diff = await capture($, ['git', 'diff', '-U0', '--no-color', '--no-ext-diff', '--find-renames', '--src-prefix=a/', '--dst-prefix=b/', before, now], worktree)

  return diff === null ? unknown(`git could not diff the reviewed tree ${before} against the worktree`) : { hunks: parseHunks(diff), note: null }
}

async function run($: EngineInterface, action: GateAction, input: Record<string, unknown>, worktree: string, repo: string): Promise<GateReply> {
  const branch = await branchOf($, worktree)
  const head = await headOf($, worktree)
  const print = await fingerprint($, worktree)
  const dir = recordsDir(worktree, branch)

  if (head === null) return { ok: false, reason: `git could not read the HEAD of ${worktree}.` }

  if (print === null) return { ok: false, reason: `git could not read the fingerprint of ${worktree}.` }

  const at = { worktree, repo, branch, head, print }
  const gate = await currentGate($, action, at, dir)

  if (typeof gate === 'string') return { ok: false, reason: gate }

  const isReviewed = gate === null || action === 'open' || action === 'verify'
  const tree = isReviewed ? await reviewedTree($, worktree) : null
  const movement: Movement = action === 'verify' && gate !== null ? await movementSince($, worktree, gate.tree, tree) : { hunks: new Map(), note: null }
  const outcome = await step($, action, input, at, gate, movement.hunks)

  if (!outcome.ok) return outcome

  const written: GateFile = {
    ...outcome.ledger,
    version: RECORD_VERSION,
    branch,
    head: isReviewed ? head : gate.head,
    fingerprint: isReviewed ? print : gate.fingerprint,
    tree: isReviewed ? tree : gate.tree,
    at: new Date(await $.clock.now()).toISOString(),
  }
  const ledgerPath = `${dir}/${ledgerFileName(written.kind)}`
  const body = recordText(written)

  await keepGateDigest($, repo, branch, await sha256Hex(body))
  await writeRecordText($, worktree, branch, GATE_RECORD, body)
  await writeWhole($, ledgerPath, renderLedger(written))

  const carried = await carryAnswers($, { repo, worktree, branch }, written.rows)
  const notes = [movement.note, carried.failure].filter(note => note !== null)

  return { ok: true, text: [ledgerSummary(written, ledgerPath, carried.rows), ...notes].join('\n') }
}

/** The main worktree of a worktree's repository, which keys the mod's store, as the board lists it; the board is refreshed once when it does not list the worktree yet. Why it cannot be named, else. */
export async function repoOf($: EngineInterface, worktree: string): Promise<{ repo: string } | { reason: string }> {
  const failure = checkoutAt(worktree) === null ? await refreshLocal($).then(() => null, (error: unknown) => messageOf(error)) : null
  const repo = checkoutAt(worktree)?.repo

  if (repo !== undefined) return { repo }

  return { reason: `The /work board does not list ${worktree}${failure === null ? '' : ` (its refresh failed: ${failure})`}, so its gate cannot be checked; call gate again after its next refresh.` }
}

/** Runs one gate action on the worktree's gate and records the outcome; a refusal says what to do. */
export async function runGate($: EngineInterface, input: Record<string, unknown>): Promise<GateReply> {
  const action = GATE_ACTIONS.find(candidate => candidate === input.action)

  if (action === undefined) return { ok: false, reason: `action must be one of ${GATE_ACTIONS.join(', ')}.` }

  const asked = text(input.worktree) || (await $.session.cwd())
  const worktree = await rootOf($, asked)

  if (worktree === null) return { ok: false, reason: `${asked} is not inside a git worktree; pass worktree.` }

  const foreign = await foreignWorktree($, worktree)

  if (foreign !== null) return { ok: false, reason: foreign }

  const listed = await repoOf($, worktree)

  if ('reason' in listed) return { ok: false, reason: listed.reason }

  return serially(() => run($, action, input, worktree, listed.repo))
}

export async function registerGateTool($: EngineInterface) {
  await $.tool.register({
    name: GATE_TOOL,
    description:
      'Keep the review gate of a worktree: open the ledger from the review (action open), record a disposition on a row (decide), move to fixing, check the rows against a new review (verify) and close as pass or blocked (close). The mod writes gate.json and the findings table; a gate.json written or edited by hand is refused until the gate is opened again. A refusal says what to do next.',
    inputSchema: GATE_SCHEMA,
  })
}
