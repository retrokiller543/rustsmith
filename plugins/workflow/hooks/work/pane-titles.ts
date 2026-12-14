import type { EngineInterface } from 'claude-code'

import { collectInbox } from './inbox/collect'
import { readQuestions } from './inbox/questions'
import { type DockedPane, INBOX_PANE, REVIEW_PANE, TASKS_PANE, WORK_PANE } from './panes'
import { board } from './state'

/** One tab of the sidebar: the pane it is and its name, which its title starts with. */
export type Tab = { id: DockedPane; name: string }

/** The name of each docked pane. */
export const TAB_NAMES: Readonly<Record<DockedPane, string>> = {
  [INBOX_PANE]: 'Needs you',
  [WORK_PANE]: 'Work',
  [REVIEW_PANE]: 'Review',
  [TASKS_PANE]: 'Tasks',
}

export const TABS: Record<string, Tab> = {
  inbox: { id: INBOX_PANE, name: TAB_NAMES[INBOX_PANE] },
  work: { id: WORK_PANE, name: TAB_NAMES[WORK_PANE] },
  review: { id: REVIEW_PANE, name: TAB_NAMES[REVIEW_PANE] },
  tasks: { id: TASKS_PANE, name: TAB_NAMES[TASKS_PANE] },
}

/** How many findings failed in the last review of every checkout; the manual ones are counted in Needs you. */
function failedFindings(): number {
  return board.checkouts.flatMap(({ records }) => records.review?.results ?? []).filter(result => result.status === 'fail').length
}

/** The title of each tab by its pane: the name, with its count when there is one. */
function titled(counts: Readonly<Partial<Record<DockedPane, number>>>): Record<string, string> {
  return Object.fromEntries(Object.values(TABS).map(({ id, name }) => [id, (counts[id] ?? 0) === 0 ? name : `${name} ${counts[id]}`]))
}

/** The titles of the tabs with how many things wait in each. */
async function tabTitles($: EngineInterface): Promise<Record<string, string>> {
  return titled({ [INBOX_PANE]: collectInbox(await readQuestions($)).length, [REVIEW_PANE]: failedFindings() })
}

/** The titles to open the tabs with: the names alone when the count fails, since the count is only a sign and the tabs open without it. */
export async function openingTitles($: EngineInterface): Promise<Record<string, string>> {
  return tabTitles($).catch(() => titled({}))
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
