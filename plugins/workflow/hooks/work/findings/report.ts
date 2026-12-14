import type { EngineInterface } from 'claude-code'

import type { Decision } from '../decisions'
import { readDecisions } from '../decisions'
import { oneLine } from '../one-line'
import { captureLine, foreignWorktree, headOf, readJson, recordsDir, writeRecord } from '../record-files'
import { queue } from '../queue'
import { fingerprint, MAX_FIX_LINES } from '../records'
import { checkoutAt } from '../state'
import type { Report, ReviewFile } from './model'
import { isDecided, mergeReview, readReport, readReviewFile, workOrder } from './model'

/** A reviewer subagent the mod saw start: who it is and the worktree its prompt names. */
type Reviewer = { by: string; worktree: string | null; order: string | null }

/** Where a report landed: the worktree, its branch and the merged record. */
type Landed = { worktree: string; branch: string | null; review: ReviewFile; decisions: Decision[] }

const MAIN_REPORTER = 'workflow:review'
const REVIEWER_NAME = /(^|[:-])reviewer$/
const RECORD = 'review.json'

const reviewers = new Map<string, Reviewer>()

const serially = queue()

export function isReviewer(subagentType: string): boolean {
  return REVIEWER_NAME.test(subagentType)
}

export function reviewerStarted(agentId: string, by: string, worktree: string | null) {
  reviewers.set(agentId, { by, worktree, order: null })
}

/** Whether a reviewer started for this worktree has not reported yet. */
export function isReviewingIn(worktree: string): boolean {
  return [...reviewers.values()].some(reviewer => reviewer.worktree === worktree)
}

/** The note added to a reviewer's prompt: what the user already decided, so it is not asked again. */
export function decidedNote(decisions: readonly Decision[]): string | null {
  const decided = decisions.filter(decision => decision.kind === 'review')

  if (decided.length === 0) return null

  return [
    'Already decided by the user; report these PASS, not MANUAL:',
    ...decided.map(decision => `- ${decision.id}${decision.subject === '' ? '' : ` ${decision.subject}`} (${oneLine(decision.question)}): "${oneLine(decision.answer)}"`),
  ].join('\n')
}

export async function rootOf($: EngineInterface, path: string): Promise<string | null> {
  const known = checkoutAt(path)?.path

  if (known !== undefined) return known

  return await captureLine($, ['git', 'rev-parse', '--show-toplevel'], path)
}

export async function branchOf($: EngineInterface, worktree: string): Promise<string | null> {
  const known = checkoutAt(worktree)

  if (known !== null) return known.branch

  return await captureLine($, ['git', 'branch', '--show-current'], worktree)
}

async function land($: EngineInterface, report: Report, worktree: string): Promise<Landed> {
  const branch = await branchOf($, worktree)
  const head = await headOf($, worktree)
  const print = await fingerprint($, worktree)
  const at = new Date(await $.clock.now()).toISOString()
  const decisions = await readDecisions($, worktree, branch)
  const previous = readReviewFile(await readJson($, `${recordsDir(worktree, branch)}/${RECORD}`))

  if (head === null) throw new Error(`git could not read the HEAD of ${worktree}.`)

  if (print === null) throw new Error(`git could not read the fingerprint of ${worktree}.`)

  const review = mergeReview(previous, report, { branch, head, fingerprint: print, at }, decisions)

  await writeRecord($, worktree, branch, RECORD, review)

  return { worktree, branch, review, decisions }
}

/** What the reply says of fixes that were left out for their length; empty when none was. */
function leftOut(findings: readonly string[]): string {
  if (findings.length === 0) return ''

  return `The fix of ${findings.join(', ')} was left out for its length: report one unified-diff hunk of at most ${MAX_FIX_LINES} lines.`
}

/**
 * Records one `report_findings` call in the worktree's `review.json` and answers with what the
 * caller should know. A reviewer's later report to the orchestrator becomes the work order.
 */
export async function recordReport($: EngineInterface, input: Record<string, unknown>, agentId: string | undefined): Promise<string> {
  const reviewer = agentId === undefined ? undefined : reviewers.get(agentId)
  const by = reviewer?.by ?? MAIN_REPORTER
  const report = readReport(input, by)
  const asked = report.worktree ?? reviewer?.worktree ?? (await $.session.cwd())
  const worktree = await rootOf($, asked)

  if (worktree === null) throw new Error(`${asked} is not inside a git worktree; pass worktree.`)

  const foreign = await foreignWorktree($, worktree)

  if (foreign !== null) throw new Error(foreign)

  const landed = await serially(() => land($, report, worktree))
  const order = workOrder(by, landed.branch, report.results, landed.decisions)
  const waiting = report.results.filter(result => result.status === 'manual' && !isDecided(result, landed.decisions)).length
  const note = leftOut(report.longFixes)

  if (reviewer !== undefined) {
    reviewer.order = order

    return `Recorded ${report.results.length} findings${waiting > 0 ? `; ${waiting} sent to the user` : ''}.${note === '' ? '' : ` ${note}`} Your report is replaced by a work order for the orchestrator: end with one short line.`
  }

  return note === '' ? order : `${order}\n\n${note}`
}

/** The work order that replaces a reviewer's own report, once it reported through the tool. */
export function takeOrder(agentId: string): string | null {
  const reviewer = reviewers.get(agentId)

  reviewers.delete(agentId)

  return reviewer?.order ?? null
}
