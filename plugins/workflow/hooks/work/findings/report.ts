import type { EngineInterface } from 'claude-code'

import type { Decision } from '../decisions'
import { readDecisions } from '../decisions'
import { capture, readJson, recordsDir, writeRecord } from '../record-files'
import { fingerprint } from '../records'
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

let writing: Promise<unknown> = Promise.resolve()

export function isReviewer(subagentType: string): boolean {
  return REVIEWER_NAME.test(subagentType)
}

export function reviewerStarted(agentId: string, by: string, worktree: string | null) {
  reviewers.set(agentId, { by, worktree, order: null })
}

/** The note added to a reviewer's prompt: what the user already decided, so it is not asked again. */
export function decidedNote(decisions: readonly Decision[]): string | null {
  const decided = decisions.filter(decision => decision.kind === 'review')

  if (decided.length === 0) return null

  return [
    'Already decided by the user; report these PASS, not MANUAL:',
    ...decided.map(decision => `- ${decision.id}${decision.subject === '' ? '' : ` ${decision.subject}`}: "${decision.answer}"`),
  ].join('\n')
}

function serially<T>(work: () => Promise<T>): Promise<T> {
  const run = writing.then(work)

  writing = run.catch(() => undefined)

  return run
}

async function rootOf($: EngineInterface, path: string): Promise<string | null> {
  const known = checkoutAt(path)?.path

  if (known !== undefined) return known

  return (await capture($, ['git', 'rev-parse', '--show-toplevel'], path))?.trim() || null
}

async function branchOf($: EngineInterface, worktree: string): Promise<string | null> {
  const known = checkoutAt(worktree)

  if (known !== null) return known.branch

  return (await capture($, ['git', 'branch', '--show-current'], worktree))?.trim() || null
}

async function land($: EngineInterface, report: Report, worktree: string): Promise<Landed> {
  const branch = await branchOf($, worktree)
  const head = (await capture($, ['git', 'rev-parse', 'HEAD'], worktree))?.trim() ?? ''
  const print = (await fingerprint($, worktree)) ?? ''
  const at = new Date(await $.clock.now()).toISOString()
  const decisions = await readDecisions($, worktree, branch)
  const previous = readReviewFile(await readJson($, `${recordsDir(worktree, branch)}/${RECORD}`))
  const review = mergeReview(previous, report, { branch, head, fingerprint: print, at }, decisions)

  await writeRecord($, worktree, branch, RECORD, review)

  return { worktree, branch, review, decisions }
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

  const landed = await serially(() => land($, report, worktree))
  const order = workOrder(by, landed.branch, report.results, landed.decisions)
  const waiting = report.results.filter(result => result.status === 'manual' && !isDecided(result, landed.decisions)).length

  if (reviewer !== undefined) {
    reviewer.order = order

    return `Recorded ${report.results.length} findings${waiting > 0 ? `; ${waiting} sent to the user` : ''}. Your report is replaced by a work order for the orchestrator: end with one short line.`
  }

  return order
}

/** The work order that replaces a reviewer's own report, once it reported through the tool. */
export function takeOrder(agentId: string): string | null {
  const reviewer = reviewers.get(agentId)

  reviewers.delete(agentId)

  return reviewer?.order ?? null
}
