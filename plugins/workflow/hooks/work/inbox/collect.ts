import type { Question, QuestionBook } from '../../../types'
import type { DecisionKind } from '../decisions'
import { gateKey, reviewKey } from '../decisions'
import type { ReviewResult } from '../records'
import type { Checkout } from '../state'
import { board } from '../state'

/** Where an item came from: an agent's question, a review line marked manual, an undecided gate row, a plan's open question, or a watch draft awaiting approval. */
export type InboxKind = 'question' | 'manual' | 'decision' | 'plan' | 'approval'

/** What answering an item settles for good: a review line or gate row in a worktree's `decisions.json`. */
export type Settles = { worktree: string; branch: string | null; kind: DecisionKind; key: string; id: string; subject: string; question: string }

/** One thing the person has to answer or decide. */
export type InboxItem = {
  key: string
  kind: InboxKind
  branch: string | null
  title: string
  detail: string
  /** One-press answers: the agent's options, or fix it / ignore and the like. */
  shorthands: string[]
  /** What the answer follows in the message, as `<prompt>: <answer>`. */
  prompt: string
  /** The agent's question this item answers: its id and the worktree it is about. */
  question: { id: string; worktree: string | null } | null
  settles: Settles | null
}

const KIND_ORDER: readonly InboxKind[] = ['question', 'approval', 'decision', 'manual', 'plan']
const SHORTHANDS: Record<InboxKind, readonly string[]> = {
  question: [],
  manual: ['fix it', 'ignore'],
  decision: ['fix it', 'defer', 'reject'],
  plan: [],
  approval: ['approve', 'skip'],
}

const answered = new Set<string>()

/** Why a question is only in memory, in the words the tab and the agent's reply share. */
export function unsavedNote(question: Question): string {
  return question.unsaved === undefined ? 'not saved: lost if the session restarts' : `not saved: ${question.unsaved}; lost if the session restarts`
}

/** The key of a question's item: its worktree and id, since two worktrees can each hold a `Q4`. */
export function questionKey({ worktree, id }: Pick<Question, 'worktree' | 'id'>): string {
  return worktree === null ? `q:${id}` : `q:${worktree}:${id}`
}

/** Hides an item whose answer was sent and that nothing records, until the session's next load. */
export function markAnswered(key: string) {
  answered.add(key)
}

function branchOf(path: string | null): string | null {
  return board.checkouts.find(checkout => checkout.path === path)?.branch ?? null
}

/** Paths inside the worktree an item is about, shortened: the item already names its branch. */
function relativeTo(worktree: string | null, text: string): string {
  return worktree === null ? text : text.split(`${worktree.replace(/\/+$/, '')}/`).join('')
}

function where(result: ReviewResult): string {
  if (result.file === null) return ''

  return result.line === null ? ` ${result.file}` : ` ${result.file}:${result.line}`
}

function manualItems(checkout: Checkout, branch: string): InboxItem[] {
  const { review, decisions } = checkout.records
  const decided = new Set(decisions.map(decision => decision.key))
  const staleNote = review?.freshness === 'stale' ? ' (stale review)' : ''
  const waiting = (review?.results ?? []).filter(result => result.status === 'manual' && !decided.has(reviewKey(result.id, result.file)))

  return waiting.map(result => ({
    key: `m:${checkout.path}:${reviewKey(result.id, result.file)}`,
    kind: 'manual',
    branch: checkout.branch,
    title: `${result.id}${where(result)} ${result.text}`.trim(),
    detail: `${result.by} on ${branch} needs your call${staleNote}`,
    shorthands: [...SHORTHANDS.manual],
    prompt: `Review finding ${result.id}${where(result)} in ${branch} ("${result.text}")`,
    question: null,
    settles: {
      worktree: checkout.path,
      branch: checkout.branch,
      kind: 'review',
      key: reviewKey(result.id, result.file),
      id: result.id,
      subject: result.file ?? '',
      question: result.text,
    },
  }))
}

function gateItems(checkout: Checkout, branch: string): InboxItem[] {
  const { gate, decisions } = checkout.records
  const decided = new Set(decisions.map(decision => decision.key))
  const undecided = (gate?.rows ?? []).filter(row => row.disposition === 'needs-decision' && !decided.has(gateKey(row.id, row.finding)))

  return undecided.map(row => ({
    key: `g:${checkout.path}:${gateKey(row.id, row.finding)}`,
    kind: 'decision',
    branch: checkout.branch,
    title: `${row.id} ${row.finding}`,
    detail: `gate of ${branch}: fix, defer or reject`,
    shorthands: [...SHORTHANDS.decision],
    prompt: `Gate row ${row.id} in ${branch} ("${row.finding}")`,
    question: null,
    settles: {
      worktree: checkout.path,
      branch: checkout.branch,
      kind: 'gate',
      key: gateKey(row.id, row.finding),
      id: row.id,
      subject: row.finding,
      question: row.finding,
    },
  }))
}

function planItems(checkout: Checkout): InboxItem[] {
  const slug = checkout.plan?.slug

  return (checkout.plan?.questions ?? []).map(question => ({
    key: `p:${checkout.path}:${slug}:${question}`,
    kind: 'plan',
    branch: checkout.branch,
    title: question,
    detail: `open question in plan ${slug}`,
    shorthands: [],
    prompt: `Open question in plan ${slug} ("${question}")`,
    question: null,
    settles: null,
  }))
}

function checkoutItems(checkout: Checkout): InboxItem[] {
  const branch = checkout.branch ?? '(detached HEAD)'

  return [...manualItems(checkout, branch), ...gateItems(checkout, branch), ...planItems(checkout)]
}

function approvalItems(): InboxItem[] {
  return (board.watch?.items ?? []).map(item => ({
    key: `a:${item.number}:${item.kind}:${item.summary}`,
    kind: 'approval',
    branch: board.watch?.pulls.find(pull => pull.number === item.number)?.branch ?? null,
    title: `#${item.number} ${item.kind}: ${item.summary}`,
    detail: item.draft ?? (item.files.length > 0 ? `files: ${item.files.join(', ')}` : 'awaiting your approval'),
    shorthands: [...SHORTHANDS.approval],
    prompt: `Pending ${item.kind} for #${item.number} (${item.summary})`,
    question: null,
    settles: null,
  }))
}

/** Everything that waits on the person, agents' questions first. */
export function collectInbox(book: QuestionBook): InboxItem[] {
  const asked: InboxItem[] = book.open.map(question => ({
    key: questionKey(question),
    kind: 'question',
    branch: branchOf(question.worktree),
    title: `${question.id} ${relativeTo(question.worktree, question.text)}`,
    detail: [relativeTo(question.worktree, question.context), question.file === undefined ? unsavedNote(question) : ''].filter(part => part !== '').join(' · '),
    shorthands: question.options,
    prompt: `${question.id} ("${question.text}")`,
    question: { id: question.id, worktree: question.worktree },
    settles: null,
  }))
  const items = [...asked, ...approvalItems(), ...board.checkouts.flatMap(checkoutItems)].filter(item => !answered.has(item.key))

  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

/** How many manual review lines of a worktree still wait on the person. */
export function waitingInReview(checkout: Checkout): number {
  return manualItems(checkout, checkout.branch ?? '').filter(item => !answered.has(item.key)).length
}
