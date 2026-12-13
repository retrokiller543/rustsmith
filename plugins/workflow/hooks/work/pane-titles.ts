import type { EngineInterface } from 'claude-code'

import { collectInbox } from './inbox/collect'
import { readQuestions } from './inbox/questions'
import { INBOX_PANE, REVIEW_PANE, TASKS_PANE, WORK_PANE } from './panes'
import { board } from './state'

/** One tab of the sidebar: the pane it is and its name, which its title starts with. */
export type Tab = { id: string; name: string }

export const TABS: Record<string, Tab> = {
  inbox: { id: INBOX_PANE, name: 'Needs you' },
  work: { id: WORK_PANE, name: 'Work' },
  review: { id: REVIEW_PANE, name: 'Review' },
  tasks: { id: TASKS_PANE, name: 'Tasks' },
}

/** How many findings failed in the last review of every checkout; the manual ones are counted in Needs you. */
function failedFindings(): number {
  return board.checkouts.flatMap(({ records }) => records.review?.results ?? []).filter(result => result.status === 'fail').length
}

/** The title of each tab by its pane: the name, with how many things wait in it when any do. */
export async function tabTitles($: EngineInterface): Promise<Record<string, string>> {
  const counts: Record<string, number> = { [INBOX_PANE]: collectInbox(await readQuestions($)).length, [REVIEW_PANE]: failedFindings() }

  return Object.fromEntries(Object.values(TABS).map(({ id, name }) => [id, (counts[id] ?? 0) === 0 ? name : `${name} ${counts[id]}`]))
}

async function retitle($: EngineInterface) {
  const titles = await tabTitles($)

  for (const pane of await $.ui.panes()) {
    const title = titles[pane.id]

    if (title !== undefined && title !== pane.title) await $.ui.open({ id: pane.id, title })
  }
}

/** Puts the counts of now in the titles of the panes that are open, each only when it changed; a pane that is not open stays closed. The title is only a sign beside the pane's content, so a failure leaves the old one and fails nothing. */
export async function syncTitles($: EngineInterface) {
  await retitle($).catch(() => undefined)
}
