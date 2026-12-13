import type { Option, Question } from '../../../types'
import type { RememberedDecision } from '../decisions'
import { fixFor, isFixLongFor } from '../findings/model'
import { sameAsBefore } from '../findings/similar'
import { isSettled, where } from '../gate/model'
import { REVIEW_TASK } from '../items/checks'
import type { Consent, ReadyPlan, WorkItem } from '../items/model'
import { itemName, readyTitle } from '../items/model'
import { oneLine, plain } from '../one-line'
import { parsePlan, splitQuestion } from '../plan'
import type { GateRecord, GateRow, ReviewResult } from '../records'
import { safeLine } from '../ship/model'
import type { Checkout } from '../state'
import { lineCount } from '../view/plan-text'
import { briefOf, plural } from '../view/shared'
import { cut } from '../watch/clean'
import type { DoneItem, PendingItem } from '../watch/model'
import type { InboxItem, InboxKind } from './collect'

/** How much of a finding a title takes, in characters. */
const BRIEF_LENGTH = 100

/** What a card says of its item and offers as answers: the words, without where an answer goes. */
export type CardText = Pick<InboxItem, 'title' | 'meta' | 'body' | 'options' | 'isExact' | 'place' | 'url' | 'fix' | 'isFixLong' | 'isStale'>

/** The word on the chip of each kind of item; null for a question, which a mark tells. */
export const CHIP: Record<InboxKind, string | null> = {
  question: null,
  plan: null,
  approval: 'HELD',
  decision: 'GATE',
  manual: 'REVIEW',
  ready: 'PLAN APPROVAL',
  consent: 'CONSENT',
  blocked: 'BLOCKED',
  handoff: 'READY',
  done: 'DONE',
}

/** What a card has when its kind says nothing else: no Markdown, no options, no place, no address, no fix. */
const BARE = { meta: '', body: '', options: [], isExact: false, place: null, url: null, fix: '', isFixLong: false, isStale: false } satisfies Partial<CardText>

/** The mod's own answers as options: none has a detail or is recommended. */
function offered(...labels: readonly string[]): Option[] {
  return labels.map(label => ({ label, detail: '', isRecommended: false }))
}

/** Paths inside the worktree an item is about, shortened: the item already names its branch. */
function relativeTo(worktree: string | null, text: string): string {
  return worktree === null ? text : text.split(`${worktree.replace(/\/+$/, '')}/`).join('')
}

/** A finding on a card: after its `name`, briefly and without markup in the title, and whole as the body unless the title shows it exactly as it is. */
function findingCard(name: string, finding: Pick<ReviewResult, 'text' | 'summary'>): Pick<CardText, 'title' | 'body'> {
  const brief = cut(plain(briefOf(finding)), BRIEF_LENGTH)

  return { title: oneLine(`${name} ${brief}`), body: oneLine(finding.text) === brief ? '' : finding.text }
}

/** The place a finding names in a checkout, or null. */
export function placeIn(checkout: Checkout, { file, line }: Pick<ReviewResult, 'file' | 'line'>): InboxItem['place'] {
  return file === null ? null : { worktree: checkout.path, file, line }
}

/** Whether the last review of a checkout is stale, so that the lines it names may have moved. */
export function isStaleIn(checkout: Checkout): boolean {
  return checkout.records.review?.freshness === 'stale'
}

/** Why a question is only in memory, in the words the tab and the agent's reply share. */
export function unsavedNote(question: Question): string {
  return question.unsaved === undefined ? 'not saved: lost if the session restarts' : `not saved: ${question.unsaved}; lost if the session restarts`
}

/** An agent's question with the options it offers; `branch` is the one of its worktree. */
export function questionCard(question: Question, branch: string | null): CardText {
  const notes = [question.file === undefined ? unsavedNote(question) : null, branch]

  return {
    ...BARE,
    title: `${question.id} ${relativeTo(question.worktree, question.text)}`,
    meta: notes.filter(note => note !== null).join(' · '),
    body: question.context,
    options: question.options,
  }
}

/** A review line that needs a person, with the answer they gave the same rule before offered first and recommended. */
export function manualCard(checkout: Checkout, branch: string, result: ReviewResult, similar: RememberedDecision | null): CardText {
  const isStale = isStaleIn(checkout)
  const staleNote = isStale ? ' (stale review)' : ''
  const before = similar === null ? [] : [{ label: sameAsBefore(similar.answer), detail: oneLine(`Same rule on ${similar.branch ?? 'detached HEAD'}: "${similar.question}"`), isRecommended: true }]

  return {
    ...BARE,
    ...findingCard(`${result.id}${where(result)}`, result),
    meta: oneLine(`${result.by} on ${branch} needs your call${staleNote}`),
    options: [...before, ...offered('fix it', 'ignore')],
    place: placeIn(checkout, result),
    fix: result.fix,
    isFixLong: result.isFixLong,
    isStale,
  }
}

/** A gate row that waits on the person, with the fix the review gave for its finding. */
export function gateCard(checkout: Checkout, branch: string, row: GateRow): CardText {
  return {
    ...BARE,
    ...findingCard(row.id, { text: row.finding, summary: '' }),
    meta: `gate of ${branch}`,
    options: offered('fix it', 'defer', 'reject'),
    place: placeIn(checkout, row),
    fix: fixFor(row, checkout.records.review?.results ?? []),
    isFixLong: isFixLongFor(row, checkout.records.review?.results ?? []),
    isStale: isStaleIn(checkout),
  }
}

/** An open question of a plan, answered in the person's own words. */
export function planQuestionCard(slug: string, question: string): CardText {
  const { question: asked, owner, context } = splitQuestion(question)

  return { ...BARE, title: plain(asked), meta: `open question in plan ${slug}${owner === null ? '' : `, for ${owner}`}`, body: context }
}

/** A gate that closed blocked, with the rows left open. */
export function blockedCard(gate: GateRecord, branch: string): CardText {
  const open = gate.rows.filter(row => !isSettled(row))

  return {
    ...BARE,
    title: oneLine(`Gate blocked on ${branch}`),
    meta: open.length === 0 ? 'no row is left open' : `${plural(open.length, 'row')} left open`,
    body: open.map(row => `- ${safeLine(`${row.id} ${row.finding}`)}`).join('\n'),
  }
}

/** A fix or reply the watcher holds back until the person approves it, with the files it changes. */
export function approvalCard({ number, kind, summary, draft, files }: PendingItem): CardText {
  const touched = files.length > 0 ? `files: ${files.join(', ')}` : ''
  const about = [draft === null ? '' : `held ${kind}`, touched].filter(part => part !== '').join(' · ')

  return { ...BARE, title: `#${number} ${kind}: ${summary}`, meta: about || 'awaiting your approval', body: draft ?? '', options: offered('approve', 'skip'), isExact: draft !== null }
}

/** Something the lead did under a grant. */
export function doneCard({ number, kind, summary, url }: DoneItem): CardText {
  return { ...BARE, title: oneLine(`#${number} ${kind}: ${summary}`), url }
}

/** A finished plan that waits for approval: its size, and the exact text the answer is about. */
export function readyCard({ title, text }: ReadyPlan): CardText {
  const tasks = parsePlan('', text).tasks.filter(task => task.parent === null && task.id !== REVIEW_TASK)

  return {
    ...BARE,
    title: readyTitle(title),
    meta: `${plural(tasks.length, 'task')} · ${plural(lineCount(text), 'line')}`,
    body: text,
    options: offered('Approve', 'Changes needed'),
    isExact: true,
  }
}

/** Work to give up or to take over, which only the person may allow. */
export function consentCard({ title, detail }: Consent): CardText {
  return { ...BARE, title, meta: 'needs your approval', body: detail, options: offered('Approve', 'Leave it as it is'), isExact: true }
}

/** A work item handed over for review, with its summary. */
export function handoffCard(item: WorkItem): CardText {
  return { ...BARE, title: plain(`Ready for your review: ${itemName(item)}`), body: item.handoff ?? '' }
}
