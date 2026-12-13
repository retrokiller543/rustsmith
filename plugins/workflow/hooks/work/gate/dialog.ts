import type { EngineInterface, ToolCallInput, ToolCallResult } from 'claude-code'

import { settle } from '../inbox/answers'
import type { InboxItem } from '../inbox/collect'
import { collectInbox } from '../inbox/collect'
import { readQuestions } from '../inbox/questions'
import { refreshLocal } from '../local'
import { oneLine } from '../one-line'
import { isRecord } from '../record-files'

export const ASK_TOOL = 'AskUserQuestion'

/** A question that opens with a gate row's name; a branch name holds no colon or question mark, so one after it ends it. */
const ROW_QUESTION = /^Gate row (\S+) in ([^\s:?]+)/

/** The question texts of a dialog call that name a gate row, each with the row's id and branch. */
function rowQuestions(input: Record<string, unknown>): { text: string; id: string; branch: string }[] {
  const asked: unknown[] = Array.isArray(input.questions) ? input.questions : []

  return asked.flatMap(one => {
    const text = isRecord(one) ? one.question : undefined
    const match = typeof text === 'string' ? ROW_QUESTION.exec(text) : null

    return typeof text === 'string' && match !== null && match[1] !== undefined && match[2] !== undefined ? [{ text, id: match[1], branch: match[2] }] : []
  })
}

/** The answers a dialog's result holds; none when it was dismissed, failed or resolved on its own after an idle time, which no one confirmed. */
function answersOf(result: ToolCallResult): Record<string, unknown> {
  if (result.deny !== undefined || result.isError === true || !isRecord(result.result)) return {}

  if (result.result.afkTimeoutMs !== undefined) return {}

  return isRecord(result.result.answers) ? result.result.answers : {}
}

/** A dialog question that names a gate row, with the person's answer to it. */
type Asked = { text: string; id: string; branch: string; answer: string }

/** The gate-row items of the board for a row id and branch, any repository. */
function rowItems(items: readonly InboxItem[], id: string, branch: string): InboxItem[] {
  return items.filter(one => one.settles?.kind === 'gate' && one.settles.id === id && one.settles.branch === branch)
}

/** The items of the row a question names that also quote its finding, so the person saw what they answered. */
function quotedItems(candidates: readonly InboxItem[], text: string): InboxItem[] {
  const said = oneLine(text)

  return candidates.filter(one => one.settles !== null && said.includes(oneLine(one.settles.question)))
}

/** Why a row stays unanswered although the question named it. */
function whyUnsettled({ id, branch }: Asked, quoted: readonly InboxItem[]): string {
  const stays = `Gate row ${id} of ${branch} stays unanswered`

  return quoted.length === 0
    ? `${stays}: the dialog question does not quote the row's finding word for word. Answer it on the Needs you tab.`
    : `${stays}: the row exists in ${quoted.length} repositories, so the answer could not be told apart. Answer it on the Needs you tab.`
}

/**
 * After the person answered an AskUserQuestion dialog that opens with `Gate row <id> in <branch>`
 * and quotes the row's finding, settles the matching Needs you item as if they had answered it on
 * the tab. The answers are read from the result only: a subagent's call, a call whose input already
 * held `answers` and a dialog that resolved on its own count for nothing, since none came from the
 * person. A question that matches no row is left alone; one that names a row but does not single
 * it out is answered with a toast saying which row stays unanswered.
 */
export async function settleDialogRows($: EngineInterface, e: ToolCallInput, result: ToolCallResult): Promise<void> {
  const input = e as Record<string, unknown>

  if (e.agentId !== undefined || input.answers !== undefined) return

  const answers = answersOf(result)
  const asked = rowQuestions(input).flatMap(({ text, id, branch }) => {
    const answer = answers[text]

    return typeof answer === 'string' && answer.trim() !== '' ? [{ text, id, branch, answer: answer.trim() }] : []
  })

  if (asked.length === 0) return

  await refreshLocal($)

  const items = collectInbox(await readQuestions($))
  const pairs: { item: InboxItem; answer: string }[] = []
  const problems: string[] = []

  for (const one of asked) {
    const named = rowItems(items, one.id, one.branch)
    const quoted = quotedItems(named, one.text)
    const [only] = quoted

    if (named.length === 0) continue

    if (quoted.length === 1 && only !== undefined) pairs.push({ item: only, answer: one.answer })
    else problems.push(whyUnsettled(one, quoted))
  }

  if (problems.length > 0) $.ui.toast(problems.join('\n'))

  if (pairs.length > 0) await settle($, pairs)
}
