import { read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import type { Draft, QuestionBook } from '../../../types'
import { messageOf } from '../errors'
import { REPORT_SCHEMA } from '../findings/model'
import { recordReport } from '../findings/report'
import { refreshLocal } from '../local'
import { board, checkoutAt, repaint } from '../state'
import { drawInbox } from '../view/inbox'
import { chooseDraft, clearDraft, discardDrafts, noteDraft, readDrafts, sendAnswers, toggleDraft } from './answers'
import { collectInbox, unsavedNote } from './collect'
import { readUnfolded, toggleExpanded, turnTo } from './expanded'
import { hydrateSeen, markSeen } from './seen'
import { sendYolo } from './yolo'
import { noticeNew } from './notify'
import { ASK_SCHEMA, CLOSE_SCHEMA, EMPTY_QUESTIONS, askQuestion, closeQuestion, readQuestions, takeNotices, text } from './questions'
import { withStanding } from './standing'

export const INBOX_PANE = 'workflow-inbox'

const ASK_TOOL = 'ask_user'
const CLOSE_TOOL = 'close_question'
const REPORT_TOOL = 'report_findings'
const ASK_NAME = 'mcp__workflow__ask_user'
const CLOSE_NAME = 'mcp__workflow__close_question'
const REPORT_NAME = 'mcp__workflow__report_findings'

/** A plugin tool's `result` is checked as an MCP tool's output: a string or content blocks, never an object. */
function reply(text: string) {
  return { result: text }
}

/** Checks for new items needing the person and notifies about them. */
export async function noticeInbox($: EngineInterface) {
  await noticeNew($, await readQuestions($))
}

export async function registerInboxTools($: EngineInterface) {
  await $.tool.register({
    name: ASK_TOOL,
    description:
      'Ask the person a question: it goes to the /work "Needs you" tab and they are notified, without stopping. Keep working on what does not depend on it; their answers arrive together in one message. Use for decisions only the person can make, not for anything the code or plan already answers.',
    inputSchema: ASK_SCHEMA,
    isDeferred: false,
  })
  await $.tool.register({
    name: CLOSE_TOOL,
    description: 'Take a question you asked with ask_user off the "Needs you" tab once it no longer matters.',
    inputSchema: CLOSE_SCHEMA,
  })
  await $.tool.register({
    name: REPORT_TOOL,
    description:
      'Report a review: every rule or tool finding with its status (fail, manual, pass, not-checked, not-applicable), file, line and text. The mod records it in the worktree, sends manual findings to the person, and hands the orchestrator a list of what to fix. Call it once with all your findings.',
    inputSchema: REPORT_SCHEMA,
  })
}

/**
 * Refreshes the board and notices what is new after a tool recorded its work. The work already
 * stands, so a failure does not fail the call: it answers a note to add to the reply, else ''.
 */
export async function refreshAfter($: EngineInterface): Promise<string> {
  return refreshLocal($)
    .then(() => noticeInbox($))
    .then(
      () => '',
      (error: unknown) => ` (the /work board could not refresh: ${messageOf(error)})`,
    )
}

/** Looks the question's worktree, or the checkouts when it names none, up when no refresh has found it yet; why that failed, when it did. */
async function findWorktree($: EngineInterface, input: Record<string, unknown>): Promise<string | undefined> {
  const worktree = text(input.worktree)

  if (worktree === '' ? board.checkouts.length > 0 : checkoutAt(worktree) !== null) return undefined

  return refreshLocal($).then(() => undefined, (error: unknown) => messageOf(error))
}

/** Notices what is new for the person, finds the question's worktree and records the question. */
async function recordAsk($: EngineInterface, input: Record<string, unknown>) {
  await noticeInbox($)

  return askQuestion($, input, await findWorktree($, input))
}

async function send($: EngineInterface, isYolo: boolean) {
  await hydrateSeen($)

  const items = collectInbox(await readQuestions($))

  await (isYolo ? sendYolo($, items) : sendAnswers($, items))
  await refreshLocal($)
}

export function registerInboxHooks(on: On) {
  on('prompt.compose', async (_, e, next) => {
    const result = await next(e)

    return { sections: withStanding(result.sections) }
  }).catch(($, e, next) => next(e))

  on('tool.run', { tool: ASK_NAME }, async ($, e) => {
    const question = await recordAsk($, e as Record<string, unknown>)

    if (question === null) return { deny: 'ask_user needs a question.' }

    await noticeInbox($)

    return reply(`Asked as ${question.id}; the person was notified.${question.file === undefined ? ` It is ${unsavedNote(question)}.` : ''} Carry on with what does not depend on it.${await takeNotices($)}`)
  }).catch(($, e, next) => ({ deny: `ask_user could not record the question: ${next.error.message}; ask it with AskUserQuestion instead.` }))

  on('tool.run', { tool: CLOSE_NAME }, async ($, e) => {
    const id = text(e.id)
    const reason = text(e.reason) || 'no longer matters'
    const worktree = text(e.worktree) || undefined
    const wasOpen = await closeQuestion($, id, { word: 'Closed', text: reason }, { worktree, byAgent: true })

    return reply(`${wasOpen ? `${id} closed.` : `${id} was not open.`}${await takeNotices($)}`)
  }).catch(($, e, next) => ({ deny: `close_question failed: ${next.error.message} The question stays on the tab.` }))

  on('tool.run', { tool: REPORT_NAME }, async ($, e) => {
    await noticeInbox($)

    const text = await recordReport($, e as Record<string, unknown>, e.agentId)

    return reply(`${text}${await refreshAfter($)}`)
  }).catch(($, e, next) => ({ deny: `report_findings failed: ${next.error.message}. Report your findings as text instead.` }))

  on('ui.render', { component: 'Pane', requestId: INBOX_PANE }, async ($, e) => {
    const book: QuestionBook = (await read($, { plugin: 'workflow', key: 'questions' })) ?? EMPTY_QUESTIONS
    const drafts: Draft[] = await readDrafts($)

    await hydrateSeen($)

    const unfolded = await readUnfolded($)

    return drawInbox($.ui.resolve(e), collectInbox(book), drafts, unfolded, {
      choose: (item, option) => void (item.isMulti === true ? toggleDraft($, item.key, option) : chooseDraft($, item.key, option)),
      note: (item, text) => void noteDraft($, item.key, text),
      undo: item => void clearDraft($, item.key),
      toggle: item => void toggleExpanded($, item.key),
      turn: (item, part) => void turnTo($, item.key, part),
      send: () => void send($, false),
      yolo: () => void send($, true),
      discard: () => void discardDrafts($),
      seen: item => void markSeen($, item.key).then(() => repaint($)),
    })
  })
}
