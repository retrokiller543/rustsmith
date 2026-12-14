import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Draft } from '../../../types'
import type { AnswerHome, Decision } from '../decisions'
import { messageOf } from '../errors'
import { findingKey, keepGateAnswers, recordDecisions } from '../decisions'
import { answerConsent } from '../items/consent'
import { answerReview } from '../items/review'
import { hanging } from '../one-line'
import type { InboxItem, Settles } from './collect'
import { markAnswered } from './collect'
import { closeQuestion } from './questions'

export const EMPTY_DRAFTS: Draft[] = []
export const drafts = atom({ plugin: 'workflow', key: 'drafts' } as const, EMPTY_DRAFTS)

export const HEADING = 'My answers from the Needs you tab:'

/** The text of a draft as it is shown and sent: `<choice> — <note>`, or whichever of the two there is; the picks of a multiple choice are joined with `, ` in place of the choice. */
export function draftText({ choice, picks = [], note }: Pick<Draft, 'choice' | 'note' | 'picks'>): string {
  return [picks.length > 0 ? picks.join(', ') : (choice ?? ''), note].filter(part => part !== '').join(' — ')
}

/** Whether a draft holds no choice, pick or note, so there is nothing to keep. */
function isEmptyDraft({ choice, picks = [], note }: Pick<Draft, 'choice' | 'note' | 'picks'>): boolean {
  return choice === null && picks.length === 0 && note === ''
}

/** Reads drafts as stored, a draft kept before choices existed (`{ key, answer }`) as a note; what is not a draft is left out. */
export function loadDrafts(raw: unknown): Draft[] {
  if (!Array.isArray(raw)) return []

  return raw.flatMap((one: unknown) => {
    const { key, choice, note, answer, picks } = (typeof one === 'object' && one !== null ? one : {}) as Record<string, unknown>
    const picked = typeof choice === 'string' && choice !== '' ? choice : null
    const text = (typeof note === 'string' ? note : typeof answer === 'string' ? answer : '').trim()

    const kept = Array.isArray(picks) ? picks.filter((pick: unknown): pick is string => typeof pick === 'string' && pick !== '') : []

    if (typeof key !== 'string' || isEmptyDraft({ choice: picked, picks: kept, note: text })) return []

    return [{ key, choice: picked, note: text, ...(kept.length > 0 ? { picks: kept } : {}) }]
  })
}

/** Changes the unsent answer to one item; a draft left with neither choice nor note is dropped. */
async function changeDraft($: EngineInterface, key: string, change: (draft: Draft) => Draft) {
  await update($, drafts, current => {
    const held = loadDrafts(current)
    const next = change(held.find(draft => draft.key === key) ?? { key, choice: null, note: '' })

    return [...held.filter(draft => draft.key !== key), ...(isEmptyDraft(next) ? [] : [next])]
  })
}

/** Picks an option for an item, keeping its note; picking the chosen one again clears the choice. */
export async function chooseDraft($: EngineInterface, key: string, option: string) {
  await changeDraft($, key, draft => ({ ...draft, choice: draft.choice === option ? null : option }))
}

/** Toggles an option of a multiple choice in an item's picks, keeping its note and the order the options were picked in. */
export async function toggleDraft($: EngineInterface, key: string, option: string) {
  await changeDraft($, key, draft => {
    const picks = draft.picks ?? []

    return { ...draft, picks: picks.includes(option) ? picks.filter(pick => pick !== option) : [...picks, option] }
  })
}

/** Sets an item's note, keeping its choice; an empty note clears it. */
export async function noteDraft($: EngineInterface, key: string, note: string) {
  await changeDraft($, key, draft => ({ ...draft, note: note.trim() }))
}

/** Drops the unsent answer to one item, choice and note. */
export async function clearDraft($: EngineInterface, key: string) {
  await changeDraft($, key, draft => ({ ...draft, choice: null, picks: [], note: '' }))
}

export async function readDrafts($: EngineInterface): Promise<Draft[]> {
  return loadDrafts(await read($, drafts))
}

/** Drops the unsent answers to these items. Every other one stays, also when its item is not there just now, since that may come back. */
export async function discardDrafts($: EngineInterface, items: readonly Pick<InboxItem, 'key'>[]) {
  const dropped = new Set(items.map(item => item.key))

  await update($, drafts, current => loadDrafts(current).filter(draft => !dropped.has(draft.key)))
}

/** The person's answer to an item: the whole text as sent, and the option picked and the note it was made from, when the tab took them. */
type Answered = { item: InboxItem; answer: string; note?: string; choice?: string | null }

/** The drafts that still answer an item on the tab, in the tab's order. An item that another session holds is answered there, so its draft is never taken. */
export function pairDrafts(items: readonly InboxItem[], current: readonly Draft[]): (Answered & { note: string })[] {
  return items.flatMap(item => {
    const draft = current.find(one => one.key === item.key)

    return draft === undefined || item.isHeld === true ? [] : [{ item, answer: draftText(draft), note: draft.note, choice: draft.choice }]
  })
}

/** The bullets of the answers of a batch. The lines of an answer after its first are indented, so that they belong to its bullet and none passes for the answer to another item. */
export function answerBullets(pairs: readonly { item: InboxItem; answer: string }[]): string[] {
  return pairs.map(({ item, answer }) => `- ${item.prompt}: ${hanging(answer)}`)
}

/** The one message that carries every answer of a batch. */
export function composeAnswers(pairs: readonly { item: InboxItem; answer: string }[]): string {
  return [HEADING, '', ...answerBullets(pairs)].join('\n')
}

/** An answered item that settles a review line or gate row. */
type Settled = { item: InboxItem; settles: Settles; answer: string; note: string }

function decisionOf(settles: Settles, answer: string, at: string): Decision {
  return { key: settles.key, kind: settles.kind, id: settles.id, subject: settles.subject, question: settles.question, answer, at }
}

/** The decisions an answer records: the item's own, and the review line a gate row stands for. */
function decisionsOf({ settles, answer }: Settled, at: string): Decision[] {
  const own = decisionOf(settles, answer, at)

  return settles.standsFor === null ? [own] : [own, { ...settles.standsFor, kind: 'review', answer, at }]
}

/** Keeps the answers to gate rows where `decide` reads them; why they could not be kept, or null. */
async function keepRows($: EngineInterface, { repo, branch }: AnswerHome, rows: readonly Decision[]): Promise<string | null> {
  if (rows.length === 0) return null

  return keepGateAnswers($, repo, branch, rows).then(
    () => null,
    (error: unknown) => messageOf(error),
  )
}

/** The message for gate rows whose answers the store did not take. */
function unansweredNote(rows: readonly Settled[], branch: string | null, failure: string): string {
  const ids = rows.map(({ settles }) => settles.id).join(', ')
  const which = rows.length === 1 ? `Gate row ${ids} of ${branch ?? 'detached HEAD'} stays` : `Gate rows ${ids} of ${branch ?? 'detached HEAD'} stay`

  return `${which} unanswered, since the answer could not be kept: ${failure}`
}

/**
 * Records what one worktree's answers settle. Gate-row answers go to the mod's store first, since
 * only that store lets `decide` settle a row; when it does not take them, they are left out of
 * `decisions.json` and stay on the tab. Answers the messages the person should see.
 */
async function recordWorktree($: EngineInterface, home: AnswerHome, answered: readonly Settled[], at: string): Promise<string[]> {
  const rows = answered.filter(({ settles }) => settles.kind === 'gate')
  const failure = await keepRows($, home, rows.map(({ settles, answer, note }) => ({ ...decisionOf(settles, answer, at), note })))
  const kept = failure === null ? answered : answered.filter(({ settles }) => settles.kind !== 'gate')
  const problems = failure === null ? [] : [unansweredNote(rows, home.branch, failure)]
  const lines = answered.flatMap(({ settles, answer, note }) => (settles.finding === undefined ? [] : [{ ...decisionOf(settles, answer, at), key: findingKey(settles.finding), note }]))
  const lost = await keepRows($, home, lines)

  if (lost !== null) problems.push(`The answer to ${lines.map(line => line.id).join(', ')} could not be kept for the gate, which may ask again: ${lost}`)

  kept.forEach(({ item }) => markAnswered(item.key))

  if (kept.length === 0) return problems

  const notRemembered = await recordDecisions($, home, kept.flatMap(one => decisionsOf(one, at)))

  return notRemembered === null ? problems : [...problems, notRemembered]
}

/** Closes, hides and records what a batch answered: decisions for review lines and gate rows, per worktree, and the answer to a finished plan or to a question about giving up or taking over work; tells the person what could not be kept. */
export async function settle($: EngineInterface, pairs: readonly Answered[]) {
  const at = new Date(await $.clock.now()).toISOString()
  const problems: string[] = []
  const byWorktree = new Map<string, { home: AnswerHome; answered: Settled[] }>()

  for (const { item, answer, note = '', choice = null } of pairs) {
    if (item.question !== null) {
      const { id, worktree } = item.question

      await closeQuestion($, id, { word: 'Answered', text: answer }, { worktree }).catch((error: unknown) => {
        problems.push(`${id} answered, but its questions file could not be updated: ${messageOf(error)}`)
      })
    }

    if (item.approves !== undefined) {
      const { slug } = item.approves

      await answerReview($, item.approves, { choice, note, text: answer, at }).catch((error: unknown) => {
        problems.push(`The plan ${slug} stays unanswered: ${messageOf(error)}`)
      })
      continue
    }

    if (item.consents !== undefined) {
      await answerConsent($, item.consents, { choice, note, text: answer, at }).catch((error: unknown) => {
        problems.push(`"${item.title}" stays unanswered: ${messageOf(error)}`)
      })
      continue
    }

    if (item.settles === null) {
      markAnswered(item.key)
      continue
    }

    const { repo, worktree, branch } = item.settles
    const group = byWorktree.get(worktree) ?? { home: { repo, worktree, branch }, answered: [] }

    group.answered.push({ item, settles: item.settles, answer, note })
    byWorktree.set(worktree, group)
  }

  for (const { home, answered } of byWorktree.values()) problems.push(...(await recordWorktree($, home, answered, at)))

  if (problems.length > 0) $.ui.toast(problems.join('\n'))
}

/**
 * Sends every drafted answer to one of `items` as one message from the person, records the decisions
 * that settle review lines and gate rows, closes answered questions and clears the drafts it sent;
 * every other draft stays. Answers how many went out.
 */
export async function sendAnswers($: EngineInterface, items: readonly InboxItem[]): Promise<number> {
  const pairs = pairDrafts(items, await readDrafts($))

  if (pairs.length === 0) return 0

  await settle($, pairs)
  await discardDrafts($, pairs.map(pair => pair.item))
  await $.prompt.submit({ text: composeAnswers(pairs), asUser: true })

  return pairs.length
}
