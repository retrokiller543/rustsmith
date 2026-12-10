import { read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import type { Draft, QuestionBook } from '../../../types'
import { REPORT_SCHEMA } from '../findings/model'
import { recordReport } from '../findings/report'
import { refreshLocal } from '../local'
import { drawInbox } from '../view/inbox'
import { EMPTY_DRAFTS, discardDrafts, sendAnswers, setDraft } from './answers'
import { collectInbox } from './collect'
import { EMPTY_EXPANDED, toggleExpanded } from './expanded'
import { sendYolo } from './yolo'
import { noticeNew } from './notify'
import { ASK_SCHEMA, CLOSE_SCHEMA, EMPTY_QUESTIONS, askQuestion, closeQuestion, readQuestions } from './questions'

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
      'Leave a question for the person in the /work "Needs you" tab and notify them, without stopping. Keep working on what does not depend on it; their answers arrive together in one message. Use for decisions only the person can make, not for anything the code or plan already answers.',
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
      'Report a review: every rule or tool finding with its status (fail, manual, pass, not-checked), file, line and text. The mod records it in the worktree, sends manual findings to the person, and hands the orchestrator a list of what to fix. Call it once with all your findings.',
    inputSchema: REPORT_SCHEMA,
  })
}

async function refreshAfter($: EngineInterface) {
  await refreshLocal($)
  await noticeInbox($)
}

async function send($: EngineInterface, isYolo: boolean) {
  const items = collectInbox(await readQuestions($))

  await (isYolo ? sendYolo($, items) : sendAnswers($, items))
  await refreshLocal($)
}

export function registerInboxHooks(on: On) {
  on('tool.run', { tool: ASK_NAME }, async ($, e) => {
    await noticeInbox($)

    const question = await askQuestion($, e as Record<string, unknown>)

    if (question === null) return { deny: 'ask_user needs a question.' }

    await noticeInbox($)

    return reply(`Asked as ${question.id}; the person was notified. Carry on with what does not depend on it.`)
  }).catch(() => ({ deny: 'ask_user could not record the question; ask it in the chat instead.' }))

  on('tool.run', { tool: CLOSE_NAME }, async ($, e) => {
    const id = typeof e.id === 'string' ? e.id : ''
    const wasOpen = await closeQuestion($, id)

    return reply(wasOpen ? `${id} closed.` : `${id} was not open.`)
  }).catch(() => ({ deny: 'close_question failed; the question stays on the tab.' }))

  on('tool.run', { tool: REPORT_NAME }, async ($, e) => {
    await noticeInbox($)

    const text = await recordReport($, e as Record<string, unknown>, e.agentId)

    await refreshAfter($)

    return reply(text)
  }).catch(($, e, next) => ({ deny: `report_findings failed: ${next.error.message}. Report your findings as text instead.` }))

  on('ui.render', { component: 'Pane', requestId: INBOX_PANE }, async ($, e) => {
    const book: QuestionBook = (await read($, { plugin: 'workflow', key: 'questions' })) ?? EMPTY_QUESTIONS
    const drafts: Draft[] = (await read($, { plugin: 'workflow', key: 'drafts' })) ?? EMPTY_DRAFTS

    const expanded: string[] = (await read($, { plugin: 'workflow', key: 'expanded' })) ?? EMPTY_EXPANDED

    return drawInbox($.ui.resolve(e), collectInbox(book), drafts, expanded, {
      draft: (item, answer) => void setDraft($, item.key, answer),
      toggle: item => void toggleExpanded($, item.key),
      send: () => void send($, false),
      yolo: () => void send($, true),
      discard: () => void discardDrafts($),
    })
  })
}
