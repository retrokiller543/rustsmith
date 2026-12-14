import type { EngineInterface } from 'claude-code'

import { YOLO_ANSWER } from '../decisions'
import { recordsDir } from '../record-files'
import { answerBullets, discardDrafts, HEADING, pairDrafts, readDrafts, settle } from './answers'
import type { InboxItem, InboxKind } from './collect'

export { YOLO_ANSWER }

const YOLO_HEADING = 'Decide these yourself: pick what fits this project best, guided by how I answered similar questions before'
const YOLO_RULES = [
  "Don't ask me about any of them. In your next reply, list what you chose for each, one line each.",
  'For a plan question, mark its bullet `Answered: <your choice>`; for a gate row, record your call with the `gate` tool, action `decide`.',
]

/** What YOLO never decides: approvals, which post to the forge in the person's name, approve a plan, or give up or take over work, and notices, which ask nothing. */
const NOT_YOLOABLE: readonly InboxKind[] = ['approval', 'ready', 'consent', 'blocked', 'handoff', 'done']

/** Whether YOLO may decide an item: not one that is held, which this session does not answer. */
export function isYoloable(item: InboxItem): boolean {
  return !NOT_YOLOABLE.includes(item.kind) && item.held === undefined
}

function pastAnswers(items: readonly InboxItem[]): string {
  const files = [...new Set(items.flatMap(item => (item.settles === null ? [] : [`${recordsDir(item.settles.worktree, item.settles.branch)}/decisions.json`])))]

  return files.length === 0 ? '' : ` (my past answers: ${files.map(file => `\`${file}\``).join(', ')})`
}

/** The one message of a YOLO send: the answers the person drafted, then everything left to the agent. */
export function composeYolo(answered: readonly { item: InboxItem; answer: string }[], left: readonly InboxItem[]): string {
  const mine = answered.length === 0 ? [] : [HEADING, '', ...answerBullets(answered), '']

  return [
    ...mine,
    `${YOLO_HEADING}${pastAnswers(left)}.`,
    '',
    ...left.map(item => `- ${item.prompt}`),
    '',
    ...YOLO_RULES,
  ].join('\n')
}

/**
 * One shot: sends the drafted answers and hands every other of `items` except approvals to the
 * agent to decide, as one message, marking them all answered. Items that arrive later wait for
 * the person again, and the drafts of any item it did not settle stay. Answers how many items it settled.
 */
export async function sendYolo($: EngineInterface, items: readonly InboxItem[]): Promise<number> {
  const answered = pairDrafts(items, await readDrafts($))
  const left = items.filter(item => isYoloable(item) && !answered.some(pair => pair.item.key === item.key))

  if (left.length === 0 && answered.length === 0) return 0

  await settle($, [...answered, ...left.map(item => ({ item, answer: YOLO_ANSWER }))])
  await discardDrafts($, [...answered.map(pair => pair.item), ...left])
  await $.prompt.submit({ text: composeYolo(answered, left), asUser: true })

  return answered.length + left.length
}
