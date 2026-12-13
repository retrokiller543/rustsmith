import type { Question, QuestionBook } from '../../../types'
import type { AnswerHome, DecisionKind } from '../decisions'
import { gateKey, rememberedIn, reviewKey } from '../decisions'
import { sameAsBefore, similarDecision } from '../findings/similar'
import { writtenGate } from '../gate/digest'
import { isOpenGate, sameFinding } from '../gate/model'
import type { ReadyPlan } from '../items/model'
import { oneLine, plain } from '../one-line'
import { splitQuestion } from '../plan'
import type { ReviewResult } from '../records'
import { isProtected } from '../ship/refusals'
import type { Checkout } from '../state'
import { board } from '../state'

/** Where an item came from: an agent's question, a review line marked manual, an undecided gate row, a plan's open question, a watch draft awaiting approval, a finished plan awaiting approval, or a branch whose gate passed and that has no pull request yet. */
export type InboxKind = 'question' | 'manual' | 'decision' | 'plan' | 'approval' | 'ready' | 'ship'

/** What one decision is about: its key, the rule or row id, the file or finding, and the question asked. */
export type Subject = { key: string; id: string; subject: string; question: string }

/**
 * What answering an item settles for good: a review line or gate row in a worktree's
 * `decisions.json`. A gate row with a rule also settles the review line it stands for, so that
 * line is not asked again once the gate closes.
 */
export type Settles = Subject & AnswerHome & { kind: DecisionKind; standsFor: Subject | null }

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
  /** The finished plan this item's answer approves or sends back. */
  approves?: ReadyPlan
}

const KIND_ORDER: readonly InboxKind[] = ['question', 'ready', 'approval', 'decision', 'manual', 'plan', 'ship']
const SHORTHANDS: Record<InboxKind, readonly string[]> = {
  question: [],
  manual: ['fix it', 'ignore'],
  decision: ['fix it', 'defer', 'reject'],
  plan: [],
  approval: ['approve', 'skip'],
  ready: ['Approve', 'Changes needed'],
  ship: ['Commit, push and open the PR', 'Commit only', 'Not yet'],
}
const COMMITTED_SHORTHANDS = ['Push and open the PR', 'Not yet']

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
  const gate = writtenGate(checkout)
  const gateRows = gate !== null && isOpenGate(gate.state) ? gate.rows : []
  const waiting = (review?.results ?? []).filter(
    result => result.status === 'manual' && !decided.has(reviewKey(result.id, result.file)) && !gateRows.some(row => sameFinding(row, result.id, result.file)),
  )

  return waiting.map(result => {
    const similar = similarDecision(result.id, result.text, rememberedIn(checkout.repo))
    const before = similar === null ? '' : ` · same rule on ${similar.branch ?? 'detached HEAD'}: "${similar.question}"`

    return {
      key: `m:${checkout.path}:${reviewKey(result.id, result.file)}`,
      kind: 'manual' as const,
      branch: checkout.branch,
      title: oneLine(`${result.id}${where(result)} ${result.text}`),
      detail: oneLine(`${result.by} on ${branch} needs your call${staleNote}${before}`),
      shorthands: similar === null ? [...SHORTHANDS.manual] : [sameAsBefore(similar.answer), ...SHORTHANDS.manual],
      prompt: oneLine(`Review finding ${result.id}${where(result)} in ${branch} ("${result.text}")`),
      question: null,
      settles: {
        repo: checkout.repo,
        worktree: checkout.path,
        branch: checkout.branch,
        kind: 'review' as const,
        key: reviewKey(result.id, result.file),
        id: result.id,
        subject: result.file ?? '',
        question: result.text,
        standsFor: null,
      },
    }
  })
}

/** The rows of a checkout's gate that wait on the person; none from a `gate.json` the gate tool did not write as it is. */
function gateItems(checkout: Checkout, branch: string): InboxItem[] {
  const { decisions } = checkout.records
  const gate = writtenGate(checkout)
  const decided = new Set(decisions.map(decision => decision.key))
  const undecided = (gate?.rows ?? []).filter(row => row.disposition === 'needs-decision' && !decided.has(gateKey(row.id, row.finding)))

  return undecided.map(row => ({
    key: `g:${checkout.path}:${gateKey(row.id, row.finding)}`,
    kind: 'decision',
    branch: checkout.branch,
    title: oneLine(`${row.id} ${row.finding}`),
    detail: `gate of ${branch}: fix, defer or reject`,
    shorthands: [...SHORTHANDS.decision],
    prompt: oneLine(`Gate row ${row.id} in ${branch} ("${row.finding}")`),
    question: null,
    settles: {
      repo: checkout.repo,
      worktree: checkout.path,
      branch: checkout.branch,
      kind: 'gate',
      key: gateKey(row.id, row.finding),
      id: row.id,
      subject: row.finding,
      question: row.finding,
      standsFor: row.rule === null ? null : { key: reviewKey(row.rule, row.file), id: row.rule, subject: row.file ?? '', question: row.finding },
    },
  }))
}

function planItems(checkout: Checkout): InboxItem[] {
  const slug = checkout.plan?.slug

  return (checkout.plan?.questions ?? []).map(question => {
    const { question: asked, owner, context } = splitQuestion(question)
    const head = `open question in plan ${slug}${owner === null ? '' : `, for ${owner}`}`

    return {
      key: `p:${checkout.path}:${slug}:${question}`,
      kind: 'plan' as const,
      branch: checkout.branch,
      title: plain(asked),
      detail: context === '' ? head : `${head}\n${plain(context)}`,
      shorthands: [],
      prompt: `Open question in plan ${slug} ("${question}")`,
      question: null,
      settles: null,
    }
  })
}

/** The branch of a checkout whose gate passed on the files as they are, with no pull request yet (none open, and none merged or closed at the current head), and which is not protected: one item to commit, push and open it. */
function shipItems(checkout: Checkout): InboxItem[] {
  const gate = writtenGate(checkout)
  const pull = board.pullRequests.get(checkout.path)
  const branch = checkout.branch
  const deferred = gate?.rows.filter(row => row.disposition === 'deferred').length ?? 0
  const isCommitted = checkout.changed === 0
  const deferredNote = deferred > 0 ? `, ${deferred} deferred` : ''

  if (gate === null || branch === null) return []

  if (gate.kind !== 'code' || gate.state !== 'pass' || gate.freshness !== 'current') return []

  if (board.forge.get(checkout.repo)?.kind !== 'ok') return []

  if (pull?.state === 'open' || pull?.state === 'draft') return []

  if ((pull?.state === 'merged' || pull?.state === 'closed') && pull.commit === checkout.head) return []

  if (isProtected(branch, null)) return []

  return [
    {
      key: `s:${checkout.path}:${checkout.head}:${gate.head}:${gate.fingerprint}`,
      kind: 'ship',
      branch,
      title: oneLine(`Ready to ship ${branch}`),
      detail: oneLine(`gate passed on the current files${deferredNote}; ${isCommitted ? 'committed' : 'uncommitted'}; no pull request yet`),
      shorthands: isCommitted ? [...COMMITTED_SHORTHANDS] : [...SHORTHANDS.ship],
      prompt: oneLine(`Ship ${branch} (gate passed, no pull request yet)`),
      question: null,
      settles: null,
    },
  ]
}

function checkoutItems(checkout: Checkout): InboxItem[] {
  const branch = checkout.branch ?? '(detached HEAD)'

  return [...manualItems(checkout, branch), ...gateItems(checkout, branch), ...planItems(checkout), ...shipItems(checkout)]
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

/** The finished drafts of this session that the person has not answered. Their key holds the digest, so a draft shown again after an edit is a new item. */
function readyItems(): InboxItem[] {
  return [...board.readyPlans.values()].flat().map(plan => ({
    key: `r:${plan.repo}:${plan.slug}:${plan.digest}`,
    kind: 'ready',
    branch: null,
    title: `Plan ready: ${plan.title}`,
    detail: plan.detail,
    shorthands: [...SHORTHANDS.ready],
    prompt: `Plan ready: ${plan.slug} ("${plan.title}")`,
    question: null,
    settles: null,
    approves: plan,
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
  const items = [...asked, ...readyItems(), ...approvalItems(), ...board.checkouts.flatMap(checkoutItems)].filter(item => !answered.has(item.key))

  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

/** How many manual review lines of a worktree still wait on the person. */
export function waitingInReview(checkout: Checkout): number {
  return manualItems(checkout, checkout.branch ?? '').filter(item => !answered.has(item.key)).length
}
