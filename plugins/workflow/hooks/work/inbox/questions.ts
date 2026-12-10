import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Question, QuestionBook } from '../../../types'

export const EMPTY_QUESTIONS: QuestionBook = { next: 1, open: [] }
export const questions = atom({ plugin: 'workflow', key: 'questions' } as const, EMPTY_QUESTIONS)

/** What the `ask_user` tool takes. */
export const ASK_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string', description: 'The question, answerable on its own' },
    context: { type: 'string', description: 'What it is about and why it matters: the task, file or finding' },
    worktree: { type: 'string', description: 'The worktree path it concerns, if any' },
    options: { type: 'array', items: { type: 'string' }, description: 'Up to four answers to offer' },
  },
  required: ['question'],
} as const

/** What the `close_question` tool takes. */
export const CLOSE_SCHEMA = {
  type: 'object',
  properties: { id: { type: 'string', description: 'The question id, such as Q3' } },
  required: ['id'],
} as const

const MAX_OPTIONS = 4

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function readQuestions($: EngineInterface): Promise<QuestionBook> {
  return read($, questions)
}

/** Records a question from the tool's input; null when it has no question text. */
export async function askQuestion($: EngineInterface, input: Record<string, unknown>): Promise<Question | null> {
  const asked = text(input.question)
  const options = Array.isArray(input.options) ? input.options.map(text).filter(option => option !== '').slice(0, MAX_OPTIONS) : []
  const askedAt = await $.clock.now()

  if (asked === '') return null

  const written = await update($, questions, book => ({
    next: book.next + 1,
    open: [
      ...book.open,
      { id: `Q${book.next}`, text: asked, context: text(input.context), worktree: text(input.worktree) || null, options, askedAt },
    ],
  }))

  return written.open[written.open.length - 1] ?? null
}

/** Takes a question off the tab; answers whether it was open. */
export async function closeQuestion($: EngineInterface, id: string): Promise<boolean> {
  let wasOpen = false

  await update($, questions, book => {
    wasOpen = book.open.some(question => question.id === id)

    return { ...book, open: book.open.filter(question => question.id !== id) }
  })

  return wasOpen
}
