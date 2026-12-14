import type { EngineInterface } from 'claude-code'

import type { QuestionBook } from '../../../types'
import type { InboxItem } from '../inbox/collect'
import { collectInbox } from '../inbox/collect'
import { attached, entryOf, isOwnWork, isSameWork, refOf, type Scope } from './model'
import { readScope, readScopeOrTell } from './state'

/** Whether an item is a consent to take over or give up work that another session holds: it asks the person, in whichever work is shown, since no session but this one waits on the answer. */
function isConsentToOthers({ kind, work }: InboxItem): boolean {
  return kind === 'consent' && entryOf(work)?.isMine === false
}

/** The items a scope shows: those of the attached work, and without any those that belong to no work; a consent about work another session holds is shown with either. */
export function inScope(items: readonly InboxItem[], scope: Scope): InboxItem[] {
  const work = attached(scope)
  const ref = work === null ? null : refOf(work)

  return items.filter(item => isConsentToOthers(item) || (ref === null ? item.work === null : isSameWork(item.work, ref)))
}

/** The items a scope shows as a set, and those it does not show. */
function splitByScope(items: readonly InboxItem[], scope: Scope): { shown: ReadonlySet<InboxItem>; rest: InboxItem[] } {
  const shown = new Set(inScope(items, scope))

  return { shown, rest: items.filter(item => !shown.has(item)) }
}

/** What waits in Needs you outside the shown work: how many items, and among them how many belong to no work. */
export type Outside = { count: number; unowned: number }

/** The items that a scope does not show, counted. */
export function outsideOf(items: readonly InboxItem[], scope: Scope): Outside {
  const { rest } = splitByScope(items, scope)

  return { count: rest.length, unowned: rest.filter(item => item.work === null).length }
}

/** What waits on the person in the work the session shows. Every view of Needs you, its count, what is sent and what notifies reads this, never `collectInbox`, which answers every work. The scope is read before the items are collected, so that both are of the same board. Rejects when the scope cannot be read. */
export async function scopedInbox($: EngineInterface, book: QuestionBook): Promise<InboxItem[]> {
  const scope = await readScope($)

  return inScope(collectInbox(book), scope)
}

/** Every item that waits, and among them those the person is notified of: those of the shown work, those of work this session registered, so that an approval the lead waits on is announced also while other work is shown, and every pending reply or fix, which is of this session's own watch whatever work its branch belongs to. */
export async function noticeableInbox($: EngineInterface, book: QuestionBook): Promise<{ all: InboxItem[]; noticeable: InboxItem[] }> {
  const scope = await readScopeOrTell($)
  const all = collectInbox(book)
  const { shown } = splitByScope(all, scope)

  return { all, noticeable: all.filter(item => shown.has(item) || item.kind === 'approval' || isOwnWork(item.work)) }
}
