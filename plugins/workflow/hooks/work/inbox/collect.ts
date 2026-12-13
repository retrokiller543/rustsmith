import type { Option, Question, QuestionBook } from '../../../types'
import type { AnswerHome, DecisionKind } from '../decisions'
import { gateKey, rememberedIn, reviewKey } from '../decisions'
import { sameAsBefore, similarDecision } from '../findings/similar'
import { writtenGate } from '../gate/digest'
import { isDecided } from '../findings/model'
import { findingText, isOpenGate, isSettled, sameFinding } from '../gate/model'
import type { Consent, ReadyPlan } from '../items/model'
import { itemId, itemName } from '../items/model'
import { oneLine, plain } from '../one-line'
import { splitQuestion } from '../plan'
import type { ReviewResult } from '../records'
import type { Checkout } from '../state'
import { board } from '../state'
import { doneKey } from '../watch/model'

/** Where an item came from: an agent's question, a review line marked manual, an undecided gate row, a plan's open question, a watch draft awaiting approval, a finished plan awaiting approval, work to give up or take over, a gate that closed blocked, work handed over for review, or something the lead did under a grant. */
export type InboxKind = 'question' | 'manual' | 'decision' | 'plan' | 'approval' | 'ready' | 'consent' | 'blocked' | 'handoff' | 'done'

/** What one decision is about: its key, the rule or row id, the file or finding, and the question asked. */
export type Subject = { key: string; id: string; subject: string; question: string }

/**
 * What answering an item settles for good: a review line or gate row in a worktree's
 * `decisions.json`. A gate row with a rule also settles the review line it stands for, so that
 * line is not asked again once the gate closes. A review line also names its whole one-line
 * `finding`, which the answer kept for the gate is tied to.
 */
export type Settles = Subject & AnswerHome & { kind: DecisionKind; standsFor: Subject | null; finding?: string }

/** One thing the person has to answer or decide; with `isMulti` its shorthands are toggled, any number of them making the answer, rather than one picked. */
export type InboxItem = {
  key: string
  kind: InboxKind
  branch: string | null
  title: string
  detail: string
  /** One-press answers: the agent's options, or fix it / ignore and the like. */
  shorthands: string[]
  isMulti?: boolean
  /** What the answer follows in the message, as `<prompt>: <answer>`. */
  prompt: string
  /** The agent's question this item answers: its id and the worktree it is about. */
  question: { id: string; worktree: string | null } | null
  settles: Settles | null
  /** The finished plan this item's answer approves or sends back. */
  approves?: ReadyPlan
  /** The question about giving up or taking over work that this item's answer allows or refuses. */
  consents?: Consent
}

const KIND_ORDER: readonly InboxKind[] = ['question', 'ready', 'consent', 'approval', 'decision', 'manual', 'plan', 'blocked', 'handoff', 'done']
const SHORTHANDS: Record<InboxKind, readonly string[]> = {
  question: [],
  manual: ['fix it', 'ignore'],
  decision: ['fix it', 'defer', 'reject'],
  plan: [],
  approval: ['approve', 'skip'],
  ready: ['Approve', 'Changes needed'],
  consent: ['Approve', 'Leave it as it is'],
  blocked: [],
  handoff: [],
  done: [],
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
  const staleNote = review?.freshness === 'stale' ? ' (stale review)' : ''
  const gate = writtenGate(checkout)
  const gateRows = gate !== null && isOpenGate(gate.state) ? gate.rows : []
  const lines = (review?.results ?? []).map(result => ({ result, finding: findingText({ rule: result.id, file: result.file, line: result.line, status: 'manual', text: result.text }) }))
  const waiting = lines.filter(one => one.result.status === 'manual' && !isDecided(one.result, decisions) && !gateRows.some(row => sameFinding(row, one.result.id, one.result.file)))

  return waiting.map(({ result, finding }) => {
    const similar = similarDecision(result.id, result.text, rememberedIn(checkout.repo))
    const before = similar === null ? '' : ` · same rule on ${similar.branch ?? 'detached HEAD'}: "${similar.question}"`

    return {
      key: `m:${checkout.path}:${reviewKey(result.id, result.file)}:${finding}`,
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
        finding,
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

/** The notice of a gate that closed blocked on the files as the gate tool wrote it; it stays until a new gate is opened, which writes a gate that is not blocked. */
function blockedItems(checkout: Checkout, branch: string): InboxItem[] {
  const gate = writtenGate(checkout)

  if (gate === null || gate.state !== 'blocked') return []

  const open = gate.rows.filter(row => !isSettled(row))

  return [
    {
      key: `b:${checkout.path}:${gate.digest}`,
      kind: 'blocked',
      branch: checkout.branch,
      title: oneLine(`Gate blocked on ${branch}`),
      detail: open.length === 0 ? 'no row is left open' : open.map(row => oneLine(`${row.id} ${row.finding}`)).join('\n'),
      shorthands: [],
      prompt: oneLine(`Gate of ${branch} closed blocked`),
      question: null,
      settles: null,
    },
  ]
}

function checkoutItems(checkout: Checkout): InboxItem[] {
  const branch = checkout.branch ?? '(detached HEAD)'

  return [...manualItems(checkout, branch), ...gateItems(checkout, branch), ...planItems(checkout), ...blockedItems(checkout, branch)]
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

/** What the lead did under a grant, one notice each; the person presses Seen and it goes, without anything reaching the lead. */
function doneItems(): InboxItem[] {
  return (board.watch?.done ?? []).map(item => ({
    key: doneKey(item),
    kind: 'done',
    branch: board.watch?.pulls.find(pull => pull.number === item.number)?.branch ?? null,
    title: oneLine(`#${item.number} ${item.kind}: ${item.summary}`),
    detail: item.url === null ? '' : oneLine(item.url),
    shorthands: [...SHORTHANDS.done],
    prompt: oneLine(`Done ${item.kind} for #${item.number} (${item.summary})`),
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

/** This session's questions about giving up or taking over work. */
function consentItems(): InboxItem[] {
  return [...board.consents.values()].flat().map(consent => ({
    key: `c:${consent.repo}:${consent.kind}:${consent.id}:${consent.askedAt}`,
    kind: 'consent',
    branch: null,
    title: consent.title,
    detail: consent.detail,
    shorthands: [...SHORTHANDS.consent],
    prompt: consent.title,
    question: null,
    settles: null,
    consents: consent,
  }))
}

/** The summary of each work item this session handed over, until the person saw it; handing it over again is a new notice. */
function handoffItems(): InboxItem[] {
  const handed = board.items.filter(entry => entry.isMine && entry.item.handedOffAt !== null && entry.item.handoff !== undefined)

  return handed.map(({ item }) => ({
    key: `h:${itemId(item)}:${item.handedOffAt}`,
    kind: 'handoff',
    branch: null,
    title: plain(`Ready for your review: ${itemName(item)}`),
    detail: item.handoff ?? '',
    shorthands: [...SHORTHANDS.handoff],
    prompt: `Handed over ${itemName(item)}`,
    question: null,
    settles: null,
  }))
}

/** What the tab says of a question's options beyond their labels: the recommended one, and each option's detail, so a label cut to fit can be read in full. Empty when there is nothing to say. */
function optionNotes(options: readonly Option[]): string {
  const recommended = options.find(option => option.isRecommended)
  const explained = options.filter(option => option.detail !== '').map(option => `- ${option.label}: ${option.detail.split('\n').join('\n  ')}`)

  return [...(recommended === undefined ? [] : [`Recommended: ${recommended.label}`]), ...explained].join('\n')
}

/** Everything that waits on the person, agents' questions first. */
export function collectInbox(book: QuestionBook): InboxItem[] {
  const asked: InboxItem[] = book.open.map(question => ({
    key: questionKey(question),
    kind: 'question',
    branch: branchOf(question.worktree),
    title: `${question.id} ${relativeTo(question.worktree, question.text)}`,
    detail: [[relativeTo(question.worktree, question.context), question.file === undefined ? unsavedNote(question) : ''].filter(part => part !== '').join(' · '), optionNotes(question.options)].filter(part => part !== '').join('\n\n'),
    shorthands: question.options.map(option => option.label),
    ...(question.answer === 'multi' ? { isMulti: true } : {}),
    prompt: `${question.id} ("${question.text}")`,
    question: { id: question.id, worktree: question.worktree },
    settles: null,
  }))
  const items = [...asked, ...readyItems(), ...consentItems(), ...approvalItems(), ...board.checkouts.flatMap(checkoutItems), ...handoffItems(), ...doneItems()].filter(item => !answered.has(item.key))

  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

/** How many manual review lines of a worktree still wait on the person. */
export function waitingInReview(checkout: Checkout): number {
  return manualItems(checkout, checkout.branch ?? '').filter(item => !answered.has(item.key)).length
}
