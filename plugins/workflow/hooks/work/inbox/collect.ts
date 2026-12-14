import type { Option, Question, QuestionBook, WorkRef } from '../../../types'
import type { AnswerHome, DecisionKind } from '../decisions'
import { gateKey, rememberedIn, reviewKey } from '../decisions'
import { similarDecision } from '../findings/similar'
import { writtenGate } from '../gate/digest'
import { isDecided, manualFinding } from '../findings/model'
import { isOpenGate, sameFinding, where } from '../gate/model'
import { newestUnmerged } from '../items/facts'
import type { Consent, ReadyPlan } from '../items/model'
import { itemId, itemName } from '../items/model'
import { oneLine } from '../one-line'
import { entryOf, isNotOpen, isOwnWork, isUnread, ownerOfCheckout, planRef, refOf } from '../scope/model'
import { ownerOfPull } from '../scope/pulls'
import type { Checkout } from '../state'
import { board, checkoutAt } from '../state'
import type { Place } from '../view/card'
import { doneKey, type PendingItem, type PullView, pendingKey } from '../watch/model'
import { isAskedHere } from './asked'
import { approvalCard, blockedCard, consentCard, doneCard, gateCard, handoffCard, manualCard, planQuestionCard, questionCard, readyCard } from './cards'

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

/**
 * One thing the person has to answer or decide; with `isMulti` its options are toggled, any number
 * of them making the answer, rather than one picked. `meta` is one line about it, such as where it
 * comes from, and `body` the Markdown to read before answering, as it was stored; either is empty
 * when there is none. `options` are the answers offered, the agent's or the mod's own, of which the
 * label is what is sent and recorded. `isExact` says the answer is about exactly the words of
 * `body`, as an approval is. `place` is the place in a file and `url` the web address it is about,
 * each null when there is none. `fix` is the unified-diff hunk a review gave for the finding, as
 * stored, empty when there is none; `isFixLong` says it was left out for its length; and `isStale`
 * says the review it comes from is stale, so the lines it names may have moved.
 */
export type InboxItem = {
  key: string
  kind: InboxKind
  branch: string | null
  title: string
  meta: string
  body: string
  options: Option[]
  isExact: boolean
  place: Place | null
  url: string | null
  fix: string
  isFixLong: boolean
  isStale: boolean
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
  /** The registered work this item belongs to; null when it belongs to none. */
  work: WorkRef | null
  /** Why this session cannot answer the item; absent when it can. */
  held?: Held
}

/** Why an item whose answer goes to the lead that builds the work is not answered here: its work is `elsewhere`, in another session, or it is `unknown` whose it is, since the work items of its repository were never read. */
export type Held = 'elsewhere' | 'unknown'

/** An item as its kind builds it, before its work is told. */
type Built = Omit<InboxItem, 'work' | 'held'>

const KIND_ORDER: readonly InboxKind[] = ['question', 'ready', 'consent', 'approval', 'decision', 'manual', 'plan', 'blocked', 'handoff', 'done']
const answered = new Set<string>()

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

function manualItems(checkout: Checkout, branch: string): Built[] {
  const { review, decisions } = checkout.records
  const gate = writtenGate(checkout)
  const gateRows = gate !== null && isOpenGate(gate.state) ? gate.rows : []
  const lines = (review?.results ?? []).map(result => ({ result, finding: manualFinding(result) }))
  const waiting = lines.filter(one => one.result.status === 'manual' && !isDecided(one.result, decisions) && !gateRows.some(row => sameFinding(row, one.result.id, one.result.file)))

  return waiting.map(({ result, finding }) => {
    const similar = similarDecision(result.id, result.text, rememberedIn(checkout.repo))

    return {
      key: `m:${checkout.path}:${reviewKey(result.id, result.file)}:${finding}`,
      kind: 'manual' as const,
      branch: checkout.branch,
      ...manualCard(checkout, branch, result, similar),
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
function gateItems(checkout: Checkout, branch: string): Built[] {
  const { decisions } = checkout.records
  const gate = writtenGate(checkout)
  const decided = new Set(decisions.map(decision => decision.key))
  const undecided = (gate?.rows ?? []).filter(row => row.disposition === 'needs-decision' && !decided.has(gateKey(row.id, row.finding)))

  return undecided.map(row => ({
    key: `g:${checkout.path}:${gateKey(row.id, row.finding)}`,
    kind: 'decision',
    branch: checkout.branch,
    ...gateCard(checkout, branch, row),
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

function planItems({ path, branch, plan }: Checkout): Built[] {
  if (plan === null) return []

  return plan.questions.map(question => ({
    key: `p:${path}:${plan.slug}:${question}`,
    kind: 'plan',
    branch,
    ...planQuestionCard(plan.slug, question),
    prompt: `Open question in plan ${plan.slug} ("${question}")`,
    question: null,
    settles: null,
  }))
}

/** The notice of a gate that closed blocked on the files as the gate tool wrote it; it stays until a new gate is opened, which writes a gate that is not blocked. */
function blockedItems(checkout: Checkout, branch: string): Built[] {
  const gate = writtenGate(checkout)

  if (gate === null || gate.state !== 'blocked') return []

  return [
    {
      key: `b:${checkout.path}:${gate.digest}`,
      kind: 'blocked',
      branch: checkout.branch,
      ...blockedCard(gate, branch),
      prompt: oneLine(`Gate of ${branch} closed blocked`),
      question: null,
      settles: null,
    },
  ]
}

/** Who holds an item of a checkout of `repo` that belongs to `work`, when that is not this session. Work of a repository that is not open here is held elsewhere too, since this session's own would be on the board. It is asked only of what is answered with a message to the lead of the session that holds the work: questions, findings and gate rows. A plan's approval and a question about giving up work are kept in the shared store, a pending reply or fix is of this session's own watch and goes to this session's lead, and a notice asks nothing. */
function holding(repo: string | null, work: WorkRef | null): Pick<InboxItem, 'held'> {
  if ([repo, work?.repo].some(one => one != null && isUnread(one))) return { held: 'unknown' }

  return isNotOpen(work) || entryOf(work)?.isMine === false ? { held: 'elsewhere' } : {}
}

/** The items of a checkout, each belonging to the work that holds the checkout. */
function checkoutItems(checkout: Checkout): InboxItem[] {
  const branch = checkout.branch ?? '(detached HEAD)'
  const work = ownerOfCheckout(checkout.path)
  const built = [...manualItems(checkout, branch), ...gateItems(checkout, branch), ...planItems(checkout), ...blockedItems(checkout, branch)]

  return built.map(item => ({ ...item, work, ...holding(checkout.repo, work) }))
}

/** How the message to the lead names a pending entry: by its id too when it has one, and by its place among `items` when another one would still be named the same. */
function approvalPrompt(item: PendingItem, items: readonly PendingItem[]): string {
  const nameOf = ({ number, id, kind, summary }: PendingItem) => `Pending ${kind} for #${number} (${summary})${id === null ? '' : ` [${id}]`}`
  const alike = items.filter(other => nameOf(other) === nameOf(item))
  const isAlone = alike.every(other => other.digest === item.digest)

  return isAlone ? nameOf(item) : `${nameOf(item)}, number ${alike.indexOf(item) + 1} of ${alike.length} named so in pending`
}

/** The pull request the watch follows under a number; null when it does not follow it. */
function followedPull(number: number): PullView | null {
  return board.watch?.pulls.find(pull => pull.number === number) ?? null
}

/** The work that holds a pull request's branch; none for a pull request the watch does not name a branch of. */
function workOfPull(number: number): WorkRef | null {
  const pull = followedPull(number)

  return pull === null ? null : ownerOfPull(pull)
}

function approvalItems(): InboxItem[] {
  return (board.watch?.items ?? []).map((item, _, items) => ({
    key: pendingKey(item),
    kind: 'approval',
    branch: followedPull(item.number)?.branch ?? null,
    work: workOfPull(item.number),
    ...approvalCard(item),
    prompt: approvalPrompt(item, items),
    question: null,
    settles: null,
  }))
}

/** What the lead did under a grant, one notice each; the person presses Seen and it goes, without anything reaching the lead. */
function doneItems(): InboxItem[] {
  return (board.watch?.done ?? []).map(item => ({
    key: doneKey(item),
    kind: 'done',
    branch: followedPull(item.number)?.branch ?? null,
    work: workOfPull(item.number),
    ...doneCard(item),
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
    work: planRef(plan.repo, plan.slug),
    ...readyCard(plan),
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
    work: { repo: consent.repo, id: consent.id },
    ...consentCard(consent),
    prompt: consent.title,
    question: null,
    settles: null,
    consents: consent,
  }))
}

/** The summary of each work item this session handed over, until the person saw it; handing it over again is a new notice. */
function handoffItems(): InboxItem[] {
  const handed = board.items.filter(entry => entry.isMine && entry.item.handedOffAt !== null && entry.item.handoff !== undefined)

  return handed.map(entry => ({
    key: `h:${itemId(entry.item)}:${entry.item.handedOffAt}`,
    kind: 'handoff',
    branch: null,
    work: refOf(entry),
    ...handoffCard(entry.item),
    prompt: `Handed over ${itemName(entry.item)}`,
    question: null,
    settles: null,
  }))
}

/** The work a question belongs to. One of another session is of the work that holds its worktree, or else of the work its `Work:` line names. One that this session asked waits on this session, so it is of the work that holds its worktree only when that is this session's own, then of the registered work its line names, then of the newest this session has not merged, which may have been registered after it was asked, and else of none, so that it is never hidden here as another session's. */
function workOfQuestion(question: Question): WorkRef | null {
  const named = question.work ?? null
  const holder = question.worktree === null ? null : ownerOfCheckout(question.worktree)
  const newest = newestUnmerged()

  if (!isAskedHere(question)) return holder ?? named

  if (isOwnWork(holder)) return holder

  if (entryOf(named) !== null) return named

  return newest === null ? null : refOf(newest)
}

/** The open questions, each with the work it belongs to. One that this session asked itself is never held, since its answer goes to the lead here. */
function questionItems({ open }: QuestionBook): InboxItem[] {
  return open.map(question => {
    const checkout = question.worktree === null ? null : checkoutAt(question.worktree)
    const branch = branchOf(question.worktree)
    const work = workOfQuestion(question)

    return {
      key: questionKey(question),
      kind: 'question' as const,
      branch,
      work,
      ...questionCard(question, branch),
      ...(question.answer === 'multi' ? { isMulti: true } : {}),
      ...(isAskedHere(question) ? {} : holding(checkout?.repo ?? null, work)),
      prompt: `${question.id} ("${question.text}")`,
      question: { id: question.id, worktree: question.worktree },
      settles: null,
    }
  })
}

/** Everything that waits on the person, agents' questions first, each item with the work it belongs to, which is none when that is not registered. This is every item of every work, since the gate's dialog looks its rows up here; what a view shows, counts, notifies or sends is `scopedInbox`'s. */
export function collectInbox(book: QuestionBook): InboxItem[] {
  const items = [...questionItems(book), ...readyItems(), ...consentItems(), ...approvalItems(), ...board.checkouts.flatMap(checkoutItems), ...handoffItems(), ...doneItems()].filter(item => !answered.has(item.key))

  return items.map(item => ({ ...item, work: entryOf(item.work) === null ? null : item.work })).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

/** How many manual review lines of a worktree still wait on the person. */
export function waitingInReview(checkout: Checkout): number {
  return manualItems(checkout, checkout.branch ?? '').filter(item => !answered.has(item.key)).length
}
