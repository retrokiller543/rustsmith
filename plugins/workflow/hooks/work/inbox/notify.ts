import type { EngineInterface } from 'claude-code'

import type { QuestionBook } from '../../../types'
import { READER_COMMAND } from '../seats'
import { noticeableInbox } from '../scope/inbox'
import type { InboxItem } from './collect'
import { hydrateSeen } from './seen'

const NOTIFY_TITLE = 'Needs you'

let seen: Set<string> | null = null

function notifyText(fresh: readonly InboxItem[]): string {
  const [first] = fresh

  if (fresh.length === 1 && first !== undefined) return first.branch === null ? first.title : `${first.branch}: ${first.title}`

  return `${fresh.length} things need you: ${fresh.map(item => item.title).join(' · ')}`
}

/** Notifies the person of items of the shown work, of this session's own work and of its own watch that were not there before, whatever work was shown then, with a toast that ends with the command that opens them in the Reader; the first look after a load only remembers what it finds. */
export async function noticeNew($: EngineInterface, book: QuestionBook) {
  await hydrateSeen($)

  const { all, noticeable } = await noticeableInbox($, book)
  const fresh = seen === null ? [] : noticeable.filter(item => !seen?.has(item.key))

  seen = new Set(all.map(item => item.key))

  if (fresh.length === 0) return

  const text = notifyText(fresh)

  $.ui.toast(`${text} · ${READER_COMMAND}`)
  await $.ui.notify(text, { title: NOTIFY_TITLE }).catch(() => undefined)
}
