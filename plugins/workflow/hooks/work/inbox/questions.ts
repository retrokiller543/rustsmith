import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Question, QuestionBook, Renumbered, Scope, WorkRef } from '../../../types'
import { newestUnmerged } from '../items/facts'
import { messageOf } from '../errors'
import { excludeRecords } from '../record-files'
import { attached, AUTO, refOf } from '../scope/model'
import { readScope } from '../scope/state'
import type { Checkout } from '../state'
import { board, checkoutAt } from '../state'
import type { Settling } from './store'
import { ANSWER_KINDS, readChoices, text } from './options'
import { appendQuestion, fileFor, loadQuestions, serially, settleInFile } from './store'

const NO_REPOSITORY = 'the session is not in a repository'
export const EMPTY_QUESTIONS: QuestionBook = { next: 1, open: [] }
export const questions = atom({ plugin: 'workflow', key: 'questions' } as const, EMPTY_QUESTIONS)

/** What the `ask_user` tool takes. */
export const ASK_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string', description: 'The question, answerable on its own' },
    context: { type: 'string', description: 'Markdown: what it is about and why it matters; tables, lists and fenced blocks are kept as written. A path, glob, command or identifier goes in backticks, since `*.log` in plain text is read as Markdown. The first line says what is being decided and why it matters; references such as paths and commits come last' },
    worktree: { type: 'string', description: 'The worktree path it concerns, if any' },
    options: {
      type: 'array',
      items: {
        anyOf: [
          { type: 'string' },
          {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'The answer in one line of at most 60 characters' },
              detail: { type: 'string', description: 'Markdown that explains the option' },
              recommended: { type: 'boolean', description: 'Whether you recommend it; only the first one counts' },
            },
            required: ['label'],
          },
        ],
      },
      description: 'Up to four answers to offer, in the order given. Each is a complete answer the person can pick as it is; never one that needs typing to finish, such as "Changes needed (say which)", because the person can add a note to any option',
    },
    answer: { type: 'string', enum: [...ANSWER_KINDS], description: 'How it is answered: one option (choice, the default with options), several (multi), yes or no (confirm), or free text (text, the default without options)' },
  },
  required: ['question'],
} as const

/** What the `close_question` tool takes. */
export const CLOSE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'The question id, such as Q3' },
    worktree: { type: 'string', description: 'The worktree path of the question; needed only when several worktrees hold a question with this id' },
    reason: { type: 'string', description: 'Why it no longer matters; written under the question in its file' },
  },
  required: ['id'],
} as const

export async function readQuestions($: EngineInterface): Promise<QuestionBook> {
  const book = await read($, questions)

  return { ...book, open: book.open.map(question => ({ ...question, ...readChoices(question.options, question.answer) })) }
}

/** The base checkout of the repository the session is in, where a question without a worktree is kept; null when the session is in none. */
function baseCheckout(): string | null {
  const repo = board.checkouts.find(checkout => checkout.isCurrent)?.repo

  return board.checkouts.find(checkout => checkout.path === repo)?.path ?? null
}

/** The worktree a question belongs to: the checkout that holds the path the agent named, else the path as named, else the base checkout. */
function worktreeOf(named: string | null): string | null {
  return named === null ? baseCheckout() : (checkoutAt(named)?.path ?? named)
}

/** The scope of the session; a scope that cannot be read is told, and stands for auto. */
async function scopeOrTell($: EngineInterface): Promise<Scope> {
  return readScope($).catch((error: unknown) => {
    $.ui.toast(`The scope could not be read: ${messageOf(error)}`)

    return AUTO
  })
}

/** The work a new question is about when its worktree holds none: the newest unmerged work this session registered, which a question asked while planning belongs to, else the attached work. */
async function workOfAsk($: EngineInterface): Promise<WorkRef | null> {
  const work = newestUnmerged() ?? attached(await scopeOrTell($))

  return work === null ? null : refOf(work)
}

/** Writes a question to its file once `.tasks/` is git-ignored: the question as written, or why it could not be (null when it has no file to go to). */
async function tryAppend($: EngineInterface, file: string | null, question: Question, floor: number): Promise<{ written: Question | null; cause: string | undefined }> {
  if (file === null || question.worktree === null) return { written: null, cause: undefined }

  return excludeRecords($, question.worktree)
    .then(() => appendQuestion($, file, question, floor))
    .then(
      written => ({ written, cause: undefined }),
      (error: unknown) => ({ written: null, cause: messageOf(error) }),
    )
}

/** Records a question from the tool's input and, in a worktree, writes it to the project's questions file; null when it has no question text. `lookupFailure` is why the worktree could not be found, which then explains why it is not saved. */
export async function askQuestion($: EngineInterface, input: Record<string, unknown>, lookupFailure?: string): Promise<Question | null> {
  const asked = text(input.question)
  const { options, answer } = readChoices(input.options, input.answer)
  const askedAt = await $.clock.now()
  const worktree = worktreeOf(text(input.worktree) || null)
  const file = fileFor(worktree)

  if (asked === '') return null

  const work = await workOfAsk($)

  return serially(async () => {
    const book = await readQuestions($)
    const draft: Question = { id: `Q${book.next}`, text: asked, context: text(input.context), worktree, options, answer, askedAt, work }
    const { written, cause } = await tryAppend($, file, draft, book.next)
    const kept = written ?? { ...draft, unsaved: cause ?? lookupFailure ?? (worktree === null ? NO_REPOSITORY : undefined) }

    await update($, questions, current => ({ ...current, next: Math.max(current.next, numberOf(kept) + 1), open: [...current.open, kept] }))

    return kept
  })
}

/** Takes what the agent has to be told, such as a question that was given a new number, out of the book; one line per notice, empty when there is none. */
export async function takeNotices($: EngineInterface): Promise<string> {
  return serially(async () => {
    const notices = (await readQuestions($)).notices ?? []

    if (notices.length > 0) await update($, questions, book => ({ ...book, notices: undefined }))

    return notices.map(notice => `\n${notice}`).join('')
  })
}

function numberOf(question: Question): number {
  return Number(question.id.slice(1))
}

function identity(question: Question): string {
  return `${question.worktree ?? ''}\n${question.id}`
}

function renumberNotice({ worktree, from, to }: Renumbered): string {
  return `${from} in ${worktree ?? 'no worktree'} is now ${to}`
}

/** What a close by an old number is refused with, when the agent still knows the question by it; null when it does not. */
function refusalFor(renamed: readonly Renumbered[], id: string, worktree: string | null | undefined): string | null {
  const old = renamed.find(entry => entry.from === id && (worktree === undefined || entry.worktree === worktree))

  return old === undefined ? null : `${id} in ${old.worktree ?? 'no worktree'} was renumbered to ${old.to} when it was saved; close ${old.to}.`
}

/** Who closes a question: the agent, which may still know it by an old number, or the person's answer, which comes from the tab. */
export type CloseScope = { worktree?: string | null; byAgent?: boolean }

/**
 * Takes a question off the tab and marks it settled in its file; answers whether it was open. A failed write leaves it open.
 * `worktree` tells which one when several worktrees hold the same id; left out, the id must be unique. The agent's close
 * by the old number of a renumbered question is refused, since the number now belongs to another question.
 */
export async function closeQuestion($: EngineInterface, id: string, settling: Settling, scope: CloseScope = {}): Promise<boolean> {
  return serially(async () => {
    const wanted = scope.worktree === undefined || scope.worktree === null ? scope.worktree : worktreeOf(scope.worktree)
    const book = await readQuestions($)
    const refusal = scope.byAgent === true ? refusalFor(book.renamed ?? [], id, wanted) : null
    const matching = book.open.filter(question => question.id === id && (wanted === undefined || question.worktree === wanted))
    const [found] = matching

    if (refusal !== null) throw new Error(refusal)

    if (matching.length > 1) throw new Error(`${id} is open in several worktrees (${matching.map(question => question.worktree ?? 'none').join(', ')}); pass the worktree.`)

    if (found === undefined) return false

    if (found.file !== undefined) await settleInFile($, found.file, id, settling, await $.clock.now())

    await update($, questions, current => {
      const renamed = (current.renamed ?? []).filter(entry => !(entry.to === found.id && entry.worktree === found.worktree))

      return { ...current, open: current.open.filter(question => identity(question) !== identity(found)), renamed: renamed.length > 0 ? renamed : undefined }
    })

    return true
  })
}

/** Writes the questions held in memory to their files where the worktree now has one; the questions as they stand afterwards, and which of them were given a new number. */
async function writeHeld($: EngineInterface, open: readonly Question[]): Promise<{ held: Question[]; renamed: Renumbered[] }> {
  const held: Question[] = []
  const renamed: Renumbered[] = []

  for (const question of open) {
    const file = question.file === undefined ? fileFor(question.worktree) : null
    const { written, cause } = await tryAppend($, file, question, numberOf(question))

    if (written !== null && written.id !== question.id) renamed.push({ worktree: question.worktree, from: question.id, to: written.id })

    held.push(written ?? (cause === undefined ? question : { ...question, unsaved: cause }))
  }

  return { held, renamed }
}

/**
 * Rebuilds the atom from the questions files of the worktrees, so a restart or another session finds
 * them again. Questions held in memory only are written first when their worktree now has a file;
 * one that was written keeps its file even when the file cannot be read back, and one whose number
 * was taken meanwhile gets a new one, which the person and the agent are told. Answers the files
 * that could not be read, each with its cause.
 */
export async function syncQuestions($: EngineInterface, checkouts: readonly Checkout[]): Promise<string[]> {
  return serially(async () => {
    const stored = await read($, questions)
    const before = await readQuestions($)
    const { held, renamed } = await writeHeld($, before.open)
    const { open, top, read: filesRead, failures } = await loadQuestions($, checkouts)
    const known = new Set(open.map(identity))
    const kept = held.filter(question => !known.has(identity(question)) && (question.file === undefined || !filesRead.has(question.file)))
    const merged = [...kept, ...open].sort((a, b) => numberOf(a) - numberOf(b))
    const told = [...(before.notices ?? []), ...renamed.map(renumberNotice)]
    const knownOld = [...(before.renamed ?? []), ...renamed].filter(entry => merged.some(question => question.id === entry.to && question.worktree === entry.worktree))
    const next = Math.max(before.next, top + 1, ...held.map(question => numberOf(question) + 1))
    const book = { next, open: merged, ...(told.length > 0 ? { notices: told } : {}), ...(knownOld.length > 0 ? { renamed: knownOld } : {}) }

    for (const entry of renamed) $.ui.toast(renumberNotice(entry))

    if (JSON.stringify(book) !== JSON.stringify(stored)) await update($, questions, () => book)

    return failures
  })
}
