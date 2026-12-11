import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Draft } from '../../../types'
import type { Decision } from '../decisions'
import { messageOf } from '../errors'
import { recordDecisions } from '../decisions'
import type { InboxItem, Settles } from './collect'
import { markAnswered } from './collect'
import { closeQuestion } from './questions'

export const EMPTY_DRAFTS: Draft[] = []
export const drafts = atom({ plugin: 'workflow', key: 'drafts' } as const, EMPTY_DRAFTS)

export const HEADING = 'My answers from the Needs you tab:'

/** Sets, or with an empty answer clears, the unsent answer to one item. */
export async function setDraft($: EngineInterface, key: string, answer: string) {
  const trimmed = answer.trim()

  await update($, drafts, current => [
    ...current.filter(draft => draft.key !== key),
    ...(trimmed === '' ? [] : [{ key, answer: trimmed }]),
  ])
}

export async function readDrafts($: EngineInterface): Promise<Draft[]> {
  return read($, drafts)
}

export async function discardDrafts($: EngineInterface) {
  await update($, drafts, () => [])
}

/** The drafts that still answer an item on the tab, in the tab's order. */
export function pairDrafts(items: readonly InboxItem[], current: readonly Draft[]): { item: InboxItem; answer: string }[] {
  return items.flatMap(item => {
    const draft = current.find(one => one.key === item.key)

    return draft === undefined ? [] : [{ item, answer: draft.answer }]
  })
}

/** The one message that carries every answer of a batch. */
export function composeAnswers(pairs: readonly { item: InboxItem; answer: string }[]): string {
  return [HEADING, '', ...pairs.map(({ item, answer }) => `- ${item.prompt}: ${answer}`)].join('\n')
}

function decisionOf(settles: Settles, answer: string, at: string): Decision {
  return { key: settles.key, kind: settles.kind, id: settles.id, subject: settles.subject, question: settles.question, answer, at }
}

/** Closes, hides and records what a batch answered: decisions for review lines and gate rows, per worktree. */
export async function settle($: EngineInterface, pairs: readonly { item: InboxItem; answer: string }[]) {
  const at = new Date(await $.clock.now()).toISOString()
  const unsaved: string[] = []
  const byWorktree = new Map<string, { branch: string | null; decisions: Decision[] }>()

  for (const { item, answer } of pairs) {
    markAnswered(item.key)

    if (item.question !== null) {
      const { id, worktree } = item.question

      await closeQuestion($, id, { word: 'Answered', text: answer }, { worktree }).catch((error: unknown) => {
        unsaved.push(`${id} answered, but its questions file could not be updated: ${messageOf(error)}`)
      })
    }

    if (item.settles === null) continue

    const group = byWorktree.get(item.settles.worktree) ?? { branch: item.settles.branch, decisions: [] }

    group.decisions.push(decisionOf(item.settles, answer, at))
    byWorktree.set(item.settles.worktree, group)
  }

  for (const [worktree, { branch, decisions }] of byWorktree) await recordDecisions($, worktree, branch, decisions)

  if (unsaved.length > 0) $.ui.toast(unsaved.join('\n'))
}

/**
 * Sends every drafted answer as one message from the person, records the decisions that settle
 * review lines and gate rows, closes answered questions and clears the drafts. Answers how many
 * went out.
 */
export async function sendAnswers($: EngineInterface, items: readonly InboxItem[]): Promise<number> {
  const pairs = pairDrafts(items, await read($, drafts))

  if (pairs.length === 0) return 0

  await settle($, pairs)
  await discardDrafts($)
  await $.prompt.submit({ text: composeAnswers(pairs), asUser: true })

  return pairs.length
}
