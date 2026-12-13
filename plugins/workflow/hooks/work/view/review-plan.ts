import type { GateRow, ResultStatus, ReviewResult } from '../records'
import type { Checkout } from '../state'
import { partsOf } from './plan-text'
import { briefOf, uniqueKeys } from './shared'

/** What a finding is drawn from: a line of the review that did not pass, or a tool that failed to run. */
export type Subject = { kind: 'result'; result: ReviewResult } | { kind: 'tool'; name: string }

/** A finding with the key its card is opened by. */
export type Finding = { key: string; subject: Subject }

/** A gate row that is open, with the key its card is drawn by. */
export type Row = { key: string; row: GateRow }

/** One reviewed checkout as it is drawn: what of it fits the limit, and how many findings and gate rows were left out. */
export type Block = { checkout: Checkout; findings: Finding[]; rows: Row[]; leftOut: number }

/** What the tab draws: the reviewed checkouts that fit, how many did not, and the branches nobody reviewed. */
export type ReviewPlan = { blocks: Block[]; hidden: number; unreviewed: string[] }

/** The text of the open finding that is drawn: one part of it, the part's index and how many parts there are. */
export type Body = { text: string; at: number; count: number }

/** How many reviewed checkouts, findings and gate rows in all, and unreviewed branch names the tab draws; the rest is counted. The engine refuses a drawing of more than 100,000 characters. */
export const LIMITS = { blocks: 10, rows: 30, names: 8 }

/** The open statuses of a result, in the order they are drawn. */
const SHOWN: readonly ResultStatus[] = ['fail', 'manual', 'not-checked']
const OPEN_VERIFICATION = new Set(['partially-resolved', 'not-addressed'])

/** The name of a branch, or of a checkout that has none. */
export function nameOf({ branch }: Pick<Checkout, 'branch'>): string {
  return branch ?? '(detached HEAD)'
}

/** Whether a gate row is still open: undecided, not dealt with, or not resolved by the verifying review. */
function isOpenRow({ disposition, verification }: GateRow): boolean {
  return disposition === 'open' || disposition === 'needs-decision' || (verification !== null && OPEN_VERIFICATION.has(verification))
}

/** The line of a finding on a folded card: its summary or first sentence, or what a tool did. */
export function lineOf(subject: Subject): string {
  return subject.kind === 'tool' ? 'failed to run' : briefOf(subject.result)
}

/** What names a finding: the rule, or the tool. */
export function idOf(subject: Subject): string {
  return subject.kind === 'tool' ? subject.name : subject.result.id
}

/** The subjects of a checkout's findings in the order they are drawn: failures, manual lines, lines not checked, tools that failed to run. */
function subjectsOf({ records: { review } }: Checkout): Subject[] {
  const results = SHOWN.flatMap(status => review?.results.filter(result => result.status === status) ?? [])
  return [...results.map((result): Subject => ({ kind: 'result', result })), ...(review?.failedTools ?? []).map((name): Subject => ({ kind: 'tool', name }))]
}

/** The findings and the open gate rows of a checkout, each with a key that is its own among all of them, since two lines of one rule in one file can repeat theirs and a finding's key can equal a row's. */
function keyedIn(checkout: Checkout): { findings: Finding[]; rows: Row[] } {
  const { path, records: { gate } } = checkout
  const subjects = subjectsOf(checkout)
  const open = gate?.rows.filter(isOpenRow) ?? []
  const keys = uniqueKeys([...subjects.map(subject => (subject.kind === 'tool' ? `review:${path}:tool:${subject.name}` : `review:${path}:${subject.result.id}:${subject.result.file ?? ''}:${subject.result.line ?? ''}`)), ...open.map(row => `review:${path}:gate:${row.id}`)])

  return {
    findings: subjects.map((subject, index) => ({ key: keys[index] ?? '', subject })),
    rows: open.map((row, index) => ({ row, key: keys[subjects.length + index] ?? '' })),
  }
}

/** Which of the checkouts are drawn, and how much of each: the first `LIMITS.blocks` that have a review or a gate, and in them findings and gate rows up to `LIMITS.rows` in all. The others are counted, not drawn. */
export function planReview(checkouts: readonly Checkout[]): ReviewPlan {
  const reviewed = checkouts.filter(({ records }) => records.review !== null || records.gate !== null)
  let room = LIMITS.rows

  const blocks = reviewed.slice(0, LIMITS.blocks).map((checkout): Block => {
    const { findings, rows } = keyedIn(checkout)
    const shownFindings = findings.slice(0, room)
    const shownRows = rows.slice(0, room - shownFindings.length)
    const leftOut = findings.length + rows.length - shownFindings.length - shownRows.length

    room -= shownFindings.length + shownRows.length

    return { checkout, findings: shownFindings, rows: shownRows, leftOut }
  })

  return { blocks, hidden: reviewed.length - blocks.length, unreviewed: checkouts.filter(checkout => !reviewed.includes(checkout)).map(nameOf) }
}

/** The key of the finding that is open: the first drawn one whose key is kept as unfolded, else the first drawn. What an earlier version kept as unfolded, such as the key of a gate row or several findings, names no more than one finding here. */
export function openKey(plan: ReviewPlan, unfolded: readonly string[]): string | null {
  const keys = plan.blocks.flatMap(({ findings }) => findings.map(({ key }) => key))

  return keys.find(key => unfolded.includes(key)) ?? keys[0] ?? null
}

/** The part of a finding's text that is drawn, `at` clamped into the parts there are; null when the text says no more than its line does. */
export function bodyOf(result: ReviewResult, part: number): Body | null {
  const collapsed = (text: string) => text.replace(/\s+/g, ' ').trim()

  if (result.text === '' || collapsed(result.text) === briefOf(result)) return null

  const all = partsOf(result.text)
  const at = Math.min(Math.max(0, part), all.length - 1)

  return { text: all[at] ?? '', at, count: all.length }
}
