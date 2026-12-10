import { read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import type { QuestionBook } from '../../types'
import { collectInbox, type InboxItem, markAnswered, noticeNew } from './inbox'
import { ASK_SCHEMA, CLOSE_SCHEMA, EMPTY_QUESTIONS, askQuestion, closeQuestion, readQuestions } from './questions'
import { drawInbox } from './view/inbox'

export const INBOX_PANE = 'workflow-inbox'

const ASK_TOOL = 'ask_user'
const CLOSE_TOOL = 'close_question'
const ASK_NAME = 'mcp__workflow__ask_user'
const CLOSE_NAME = 'mcp__workflow__close_question'

function reply(text: string, result: unknown) {
  return { result, content: [{ type: 'text' as const, text }] }
}

/** Checks for new items needing the person and notifies about them. */
export async function noticeInbox($: EngineInterface) {
  await noticeNew($, await readQuestions($))
}

export async function registerAskTools($: EngineInterface) {
  await $.tool.register({
    name: ASK_TOOL,
    description:
      'Leave a question for the person in the /work "Needs you" tab and notify them, without stopping. Keep working on what does not depend on it; their answer arrives as a message starting "Answer to Q<n>". Use for decisions only the person can make, not for anything the code or plan already answers.',
    inputSchema: ASK_SCHEMA,
    isDeferred: false,
  })
  await $.tool.register({
    name: CLOSE_TOOL,
    description: 'Take a question you asked with ask_user off the "Needs you" tab once it is answered or no longer matters.',
    inputSchema: CLOSE_SCHEMA,
  })
}

async function answer($: EngineInterface, item: InboxItem, text: string) {
  const trimmed = text.trim()

  if (trimmed === '') return

  if (item.questionId !== null) await closeQuestion($, item.questionId)
  else markAnswered(item.key)

  $.ui.invalidate('ui.render')
  await $.prompt.submit({ text: `${item.prompt}: ${trimmed}`, asUser: true })
}

async function dismiss($: EngineInterface, item: InboxItem) {
  if (item.questionId !== null) await closeQuestion($, item.questionId)
  else markAnswered(item.key)

  $.ui.invalidate('ui.render')
}

export function registerAskHooks(on: On) {
  on('tool.run', { tool: ASK_NAME }, async ($, e) => {
    await noticeInbox($)

    const question = await askQuestion($, e as Record<string, unknown>)

    if (question === null) return { deny: 'ask_user needs a question.' }

    await noticeInbox($)

    return reply(`Asked as ${question.id}; the person was notified. Carry on with what does not depend on it.`, question)
  }).catch(() => ({ deny: 'ask_user could not record the question; ask it in the chat instead.' }))

  on('tool.run', { tool: CLOSE_NAME }, async ($, e) => {
    const id = typeof e.id === 'string' ? e.id : ''
    const wasOpen = await closeQuestion($, id)

    return reply(wasOpen ? `${id} closed.` : `${id} was not open.`, { closed: wasOpen })
  }).catch(() => ({ deny: 'close_question failed; the question stays on the tab.' }))

  on('ui.render', { component: 'Pane', requestId: INBOX_PANE }, async ($, e) => {
    const book: QuestionBook = (await read($, { plugin: 'workflow', key: 'questions' })) ?? EMPTY_QUESTIONS

    return drawInbox($.ui.resolve(e), collectInbox(book), {
      answer: (item, text) => void answer($, item, text),
      dismiss: item => void dismiss($, item),
    })
  })
}
