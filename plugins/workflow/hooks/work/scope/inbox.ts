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

/** What waits on the person in the work the session shows. Every view of Needs you, its count, what is sent and what notifies reads this, never `collectInbox`, which answers every work. Rejects when the scope cannot be read. */
export async function scopedInbox($: EngineInterface, book: QuestionBook): Promise<InboxItem[]> {
  return inScope(collectInbox(book), await readScope($))
}

/** Every item that waits, and among them those the person is notified of: those of the shown work, and those of work this session registered, so that an approval the lead waits on is announced also while other work is shown. */
export async function noticeableInbox($: EngineInterface, book: QuestionBook): Promise<{ all: InboxItem[]; noticeable: InboxItem[] }> {
  const all = collectInbox(book)
  const shown = new Set(inScope(all, await readScopeOrTell($)))

  return { all, noticeable: all.filter(item => shown.has(item) || isOwnWork(item.work)) }
}

/** The keys of the items of other work than the session shows, whose drafts stay when the shown ones are sent or dropped. */
export async function keysOutside($: EngineInterface, book: QuestionBook): Promise<ReadonlySet<string>> {
  const all = collectInbox(book)
  const shown = new Set(inScope(all, await readScope($)))

  return new Set(all.filter(item => !shown.has(item)).map(item => item.key))
}
