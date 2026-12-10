import type { EngineInterface } from 'claude-code'

import type { QuestionBook } from '../../types'
import type { ReviewResult } from './records'
import type { Checkout } from './state'
import { board } from './state'

/** Where an item came from: an agent's question, a review line marked manual, an undecided gate row, a plan's open question, or a watch draft awaiting approval. */
export type InboxKind = 'question' | 'manual' | 'decision' | 'plan' | 'approval'

/** One thing the person has to answer or decide. */
export type InboxItem = {
  key: string
  kind: InboxKind
  branch: string | null
  title: string
  detail: string
  options: string[]
  /** What the answer is sent after, as `<prompt>: <answer>`. */
  prompt: string
  questionId: string | null
}

const NOTIFY_TITLE = 'Needs you'
const KIND_ORDER: readonly InboxKind[] = ['question', 'approval', 'decision', 'manual', 'plan']

let seen: Set<string> | null = null

const answered = new Set<string>()

/** Hides an item the person answered or dismissed in the tab until the session's next load. */
export function markAnswered(key: string) {
  answered.add(key)
}

function branchOf(path: string | null): string | null {
  return board.checkouts.find(checkout => checkout.path === path)?.branch ?? null
}

function where(result: ReviewResult): string {
  if (result.file === null) return ''

  return result.line === null ? ` ${result.file}` : ` ${result.file}:${result.line}`
}

function checkoutItems(checkout: Checkout): InboxItem[] {
  const branch = checkout.branch ?? '(detached HEAD)'
  const { review, gate } = checkout.records
  const staleNote = review?.freshness === 'stale' ? ' (stale review)' : ''
  const manual = (review?.results ?? []).filter(result => result.status === 'manual')
  const undecided = (gate?.rows ?? []).filter(row => row.disposition === 'needs-decision')
  const planQuestions = checkout.plan?.questions ?? []
  const base = { branch: checkout.branch, options: [], questionId: null }

  return [
    ...manual.map(result => ({
      ...base,
      key: `m:${checkout.path}:${result.id}:${result.file}:${result.line}`,
      kind: 'manual' as const,
      title: `${result.id}${where(result)} ${result.text}`.trim(),
      detail: `review of ${branch} needs your call${staleNote}`,
      prompt: `On review finding ${result.id}${where(result)} in ${branch}`,
    })),
    ...undecided.map(row => ({
      ...base,
      key: `g:${checkout.path}:${row.id}:${row.finding}`,
      kind: 'decision' as const,
      title: `${row.id} ${row.finding}`,
      detail: `gate of ${branch}: fix, defer or reject`,
      prompt: `Decision on gate row ${row.id} (${row.finding}) in ${branch}`,
    })),
    ...planQuestions.map(question => ({
      ...base,
      key: `p:${checkout.path}:${checkout.plan?.slug}:${question}`,
      kind: 'plan' as const,
      title: question,
      detail: `open question in plan ${checkout.plan?.slug}`,
      prompt: `Answer to the open question in plan ${checkout.plan?.slug} ("${question}")`,
    })),
  ]
}

function approvalItems(): InboxItem[] {
  return (board.watch?.items ?? []).map(item => ({
    key: `a:${item.number}:${item.kind}:${item.summary}`,
    kind: 'approval',
    branch: board.watch?.pulls.find(pull => pull.number === item.number)?.branch ?? null,
    title: `#${item.number} ${item.kind}: ${item.summary}`,
    detail: item.draft ?? (item.files.length > 0 ? `files: ${item.files.join(', ')}` : 'awaiting your approval'),
    options: ['approve'],
    prompt: `On the pending ${item.kind} for #${item.number} (${item.summary})`,
    questionId: null,
  }))
}

/** Everything that waits on the person, agents' questions first. */
export function collectInbox(book: QuestionBook): InboxItem[] {
  const asked: InboxItem[] = book.open.map(question => ({
    key: `q:${question.id}`,
    kind: 'question',
    branch: branchOf(question.worktree),
    title: `${question.id} ${question.text}`,
    detail: question.context,
    options: question.options,
    prompt: `Answer to ${question.id} ("${question.text}")`,
    questionId: question.id,
  }))
  const items = [...asked, ...approvalItems(), ...board.checkouts.flatMap(checkoutItems)].filter(item => !answered.has(item.key))

  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

function notifyText(fresh: readonly InboxItem[]): string {
  const [first] = fresh

  if (fresh.length === 1 && first !== undefined) return first.branch === null ? first.title : `${first.branch}: ${first.title}`

  return `${fresh.length} things need you: ${fresh.map(item => item.title).join(' · ')}`
}

/** Notifies the person of items that were not there before; the first look after a load only remembers what it finds. */
export async function noticeNew($: EngineInterface, book: QuestionBook) {
  const items = collectInbox(book)
  const fresh = seen === null ? [] : items.filter(item => !seen?.has(item.key))

  seen = new Set(items.map(item => item.key))

  if (fresh.length === 0) return

  const text = notifyText(fresh)

  $.ui.toast(text)
  await $.ui.notify(text, { title: NOTIFY_TITLE }).catch(() => undefined)
}
