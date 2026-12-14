import type { EngineInterface } from 'claude-code'

import type { Question, WorkRef } from '../../../types'
import { messageOf } from '../errors'
import { questionSection } from '../plan'
import { queue } from '../queue'
import { oneLine } from '../one-line'
import { readChoices } from './options'
import { recordsDir } from '../record-files'
import type { Checkout } from '../state'
import { checkoutAt } from '../state'

const HEADING = '## Open questions'
const WRITE_ATTEMPTS = 5
const OPTION_SEPARATOR = ' · '
const HEAD = /^- \*\*Q(\d+)\*\* \(asked (\d{4}-\d{2}-\d{2})\): (.*)$/
const FIELDS = ['Options', 'Details', 'Recommended', 'Answer', 'Work', 'Context', 'Answered', 'Closed'] as const
const FIELD = new RegExp(`^(${FIELDS.join('|')}): ?(.*)$`)
const MARKDOWN = /[\\`*_[\]<>#|·]/g
const WORK_ID = /^(plan|act):\S+$/
const ESCAPED = /\\([\\`*_[\]<>#|·])/g
const ESCAPED_BLOCK = /\\([\\`*_[\]<>#|·nrlp])/g
const BREAKS: Record<string, string> = { n: '\n', r: '\r', l: '\u2028', p: '\u2029' }
const LETTER_OF: Record<string, string> = Object.fromEntries(Object.entries(BREAKS).map(([letter, char]) => [char, letter]))

/** One bullet of a questions file as read back; `isWorkUnread` says that its `Work:` line names no work, so the question has none. */
type Entry = { n: number; question: Question; isSettled: boolean; isWorkUnread: boolean }

/** How a question is settled in its file: an answer from Send, or the agent's reason for closing it. */
export type Settling = { word: 'Answered' | 'Closed'; text: string }

/** Runs file work one piece at a time, so two writes of this session never interleave. */
export const serially = queue()

/** The name of a worktree's questions file inside its records folder. */
export const QUESTIONS_FILE = 'questions.md'

/** The file a worktree's questions go to: `questions.md` in its branch's records folder; null on a detached HEAD. */
function questionsPath(checkout: Checkout): string | null {
  return checkout.branch === null ? null : `${recordsDir(checkout.path, checkout.branch)}/${QUESTIONS_FILE}`
}

/** A field on one line with its markdown characters backslash-escaped, so it reads back as written and cannot pass for the file's structure. */
function escapeField(text: string): string {
  return oneLine(text).replace(MARKDOWN, '\\$&')
}

function unescapeField(text: string): string {
  return text.replace(ESCAPED, '$1')
}

/** Markdown on one line of the file: escaped like a field, with each line break written `\n` (and a lone carriage return, U+2028 and U+2029 `\r`, `\l`, `\p`), which no escaped text holds since a backslash is written `\\`. */
function escapeBlock(text: string): string {
  return text.trim().replace(MARKDOWN, '\\$&').replace(/\r\n/g, '\n').replace(/[\n\r\u2028\u2029]/g, char => `\\${LETTER_OF[char]}`)
}

function unescapeBlock(text: string): string {
  return text.replace(ESCAPED_BLOCK, (_, char: string) => (BREAKS[char] ?? char))
}

/** The parts of a line of `·`-separated texts: a bare `·` separates, an escaped one belongs to its text, and each part gives back the space around the separator. */
function splitParts(line: string): string[] {
  const parts = ['']
  let index = 0

  while (index < line.length) {
    const char = line.charAt(index)

    if (char === '\\') {
      parts[parts.length - 1] += line.slice(index, index + 2)
      index += 2
    } else if (char === '·') {
      parts.push('')
      index += 1
    } else {
      parts[parts.length - 1] += char
      index += 1
    }
  }

  return parts.map((part, at) => part.slice(at === 0 ? 0 : Number(part.startsWith(' ')), part.endsWith(' ') && at < parts.length - 1 ? -1 : undefined))
}

function dayOf(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

/** The bullet a question is written as. The `Work:` line stands last, after `Context:`: a version of the plugin from before that line joins a line it does not know to the field above it, so there the repository path lands in the context text and not in the options, the recommendation or the answer. */
export function formatQuestion(question: Question): string {
  const { options } = question
  const recommended = options.findIndex(option => option.isRecommended)
  const lines = [`- **${question.id}** (asked ${dayOf(question.askedAt)}): ${escapeField(question.text)}`]

  if (options.length > 0) lines.push(`  Options: ${options.map(option => escapeField(option.label)).join(OPTION_SEPARATOR)}`)

  if (options.some(option => option.detail !== '')) lines.push(`  Details: ${options.map(option => escapeBlock(option.detail)).join(OPTION_SEPARATOR)}`)

  if (recommended !== -1) lines.push(`  Recommended: ${recommended + 1}`)

  if (question.answer !== readChoices(options, undefined).answer) lines.push(`  Answer: ${question.answer}`)

  if (question.context !== '') lines.push(`  Context: ${escapeBlock(question.context)}`)

  if (question.work != null) lines.push(`  Work: ${escapeField(question.work.id)}${OPTION_SEPARATOR}${escapeField(question.work.repo)}`)

  return lines.join('\n')
}

/** The fields of a bullet: the question's own text (`Text`, continued over wrapped lines) and the labelled lines below it. */
type FieldName = 'Text' | (typeof FIELDS)[number]

function isFieldName(name: string | undefined): name is Exclude<FieldName, 'Text'> {
  return FIELDS.some(field => field === name)
}

/** A bullet of a questions file split into its head line and its fields; the text a hand-wrapped head continues on is kept under `Text`. */
type Bullet = { head: RegExpExecArray; fields: Map<FieldName, string> }

function joinWords(...parts: (string | undefined)[]): string {
  return parts.filter(part => part !== undefined && part !== '').join(' ')
}

/** Splits a section into bullets by line: an indented line belongs to the bullet above, and one that starts no field continues the field before it. */
function splitBullets(section: string): Bullet[] {
  const found: Bullet[] = []
  let current: Bullet | null = null
  let field: FieldName = 'Text'

  for (const line of section.split('\n')) {
    const head = HEAD.exec(line)
    const named = FIELD.exec(line.trim())
    const label = named?.[1]

    if (head !== null) {
      current = { head, fields: new Map() }
      field = 'Text'
      found.push(current)
    } else if (!/^\s+\S/.test(line)) {
      current = null
    } else if (current !== null && isFieldName(label)) {
      field = label
      current.fields.set(field, named?.[2] ?? '')
    } else if (current !== null) {
      current.fields.set(field, joinWords(current.fields.get(field), line.trim()))
    }
  }

  return found
}

/** The work a `Work:` line names: its id and the absolute path of its repository, set apart by `·`. The repository need not be the one of the file, since a session may ask about a worktree of another repository than its work is in. Undefined for anything else, since the value comes from a file that anyone may have written. */
function readWork(value: string): WorkRef | undefined {
  const [id, path, ...rest] = splitParts(value).map(unescapeField)

  if (id === undefined || path === undefined || rest.length > 0 || !WORK_ID.test(id) || !path.startsWith('/')) return undefined

  return { repo: path, id }
}

function readEntry({ head, fields }: Bullet, worktree: string, file: string): Entry {
  const n = Number(head[1])
  const labels = splitParts(fields.get('Options') ?? '').map(unescapeField)
  const details = splitParts(fields.get('Details') ?? '').map(unescapeBlock)
  const recommended = Number(fields.get('Recommended'))
  const { options, answer } = readChoices(
    (fields.has('Options') ? labels : []).flatMap((label, index) => (label === '' ? [] : [{ label, detail: details[index] ?? '', recommended: recommended === index + 1 }])),
    fields.get('Answer'),
  )

  const named = fields.get('Work')
  const work = named === undefined ? undefined : readWork(named)

  return {
    n,
    isSettled: fields.has('Answered') || fields.has('Closed'),
    isWorkUnread: named !== undefined && work === undefined,
    question: {
      id: `Q${n}`,
      text: unescapeField(joinWords(head[3], fields.get('Text'))),
      context: unescapeBlock(fields.get('Context') ?? ''),
      worktree,
      options,
      answer,
      askedAt: Date.parse(head[2] ?? ''),
      file,
      ...(work === undefined ? {} : { work }),
    },
  }
}

/** The questions a file holds, settled ones too. */
export function readEntries(text: string, worktree: string, file: string): Entry[] {
  return splitBullets(questionSection(text)).map(bullet => readEntry(bullet, worktree, file))
}

/** A file's text; null when it does not exist. Any other failure rejects, so a file that cannot be read is never taken for an empty one. */
async function readFile($: EngineInterface, path: string): Promise<string | null> {
  return (await $.fs.exists(path)) ? $.fs.read(path) : null
}

/** Asked right before each write `change` makes, a retried one too; false stops the change with nothing more written, and before a retry makes the failed write's error reject. */
export type WriteGuard = () => Promise<boolean>

/** What one write came to: it landed, another writer got there first, or the guard stopped it. */
type Written = 'landed' | 'missed' | 'stopped'

const UNGUARDED: WriteGuard = async () => true

async function put($: EngineInterface, path: string, text: string, version: number | undefined): Promise<Written> {
  if (version === undefined) return $.fs.write(path, text).then(() => 'landed' as const)

  return (await $.fs.write(path, text, { ifVersion: version })).isSet ? 'landed' : 'missed'
}

/**
 * Writes at the version the file was read at; `missed` when another writer got there first. A file with no version
 * is written unconditionally. A write that rejects may have left the file part written, or have written nothing
 * because another session's write came first. The file is read again: when it is empty or holds a prefix of this
 * text, it is a torn write of this one and is written once more at its current version, as the engine advises.
 * Otherwise another session changed it, and the answer is `missed`, so the caller reads it again and edits anew.
 * The guard is asked before each of the two writes; when it refuses or fails before the second, the write's own
 * failure rejects, saying why it was not written again, since the first write may have left the file part written.
 */
async function writeAt($: EngineInterface, path: string, text: string, version: number | undefined, guard: WriteGuard): Promise<Written> {
  if (!(await guard())) return 'stopped'

  return put($, path, text, version).catch(async error => {
    const current = await $.fs.stat(path).catch(() => null)
    const held = current === null ? null : await readFile($, path).catch(() => null)

    if (current === null || held === null) throw error

    if (held !== '' && !text.startsWith(held)) return 'missed'

    const isAllowed = await guard().catch((failure: unknown) => {
      throw unretried(error, path, `its check failed: ${messageOf(failure)}`)
    })

    if (!isAllowed) throw unretried(error, path, 'its check refused')

    return put($, path, text, current.version)
  })
}

/** A failed write that was not tried again: its own message and cause, with why. */
function unretried(error: unknown, path: string, why: string): Error {
  return new Error(`${messageOf(error)}; ${path} was not written again: ${why}`, { cause: error })
}

/**
 * Reads a file, lets `edit` make its new text, and writes it only if no one changed the file since the read;
 * otherwise it reads again and retries, up to five times, then rejects. `edit` answers null to leave the file alone,
 * and may be async, to check something between the read and the write. `guard` is asked before every write, and
 * stops the change when it answers false; after a write that failed, that rejects with the write's failure. Left
 * out, every write goes ahead.
 * The write is conditional and lands in the file itself, not through a temporary one: another session's change
 * is never overwritten, at the price that a reader may see the file part written.
 */
export async function change($: EngineInterface, path: string, edit: (text: string | null) => string | null | Promise<string | null>, guard = UNGUARDED) {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    const isThere = await $.fs.exists(path)
    const version = isThere ? (await $.fs.stat(path)).version : 0
    const text = isThere ? await $.fs.read(path) : null
    const edited = await edit(text)

    if (edited === null || (await writeAt($, path, edited, version, guard)) !== 'missed') return
  }

  throw new Error(`${path} kept changing; gave up after ${WRITE_ATTEMPTS} tries`)
}

/** The worktree's questions file: the worktree must be a known checkout on a branch. */
export function fileFor(worktree: string | null): string | null {
  const home = worktree === null ? null : checkoutAt(worktree)

  return home === null ? null : questionsPath(home)
}

/** The lines with a bullet added at the end of the `## Open questions` section; the heading is added when missing. */
function insertBullet(lines: readonly string[], bullet: string): string[] {
  const all = lines.some(line => line.trim() === HEADING) ? [...lines] : [...lines, '', HEADING]
  const start = all.findIndex(line => line.trim() === HEADING)
  const next = all.findIndex((line, index) => index > start && line.startsWith('## '))
  let end = next === -1 ? all.length : next

  while (end > start + 1 && all[end - 1]?.trim() === '') end -= 1

  all.splice(end, 0, ...(end === start + 1 ? [''] : []), ...bullet.split('\n'))

  return all
}

/**
 * Adds a question at the end of a file's `## Open questions` section, creating the file or the section when missing.
 * Its number is chosen from the text being edited: at least `floor`, and above every number the file holds, so two
 * sessions never write the same one. A question the file already holds under its id and text is not written twice.
 * Answers the question as written, with its final id and file.
 */
export async function appendQuestion($: EngineInterface, path: string, question: Question, floor: number): Promise<Question> {
  let written: Question = { ...question, file: path, unsaved: undefined }

  await change($, path, current => {
    const entries = readEntries(current ?? '', '', path)
    const held = entries.some(entry => entry.question.id === question.id && entry.question.text === oneLine(question.text))
    const id = `Q${Math.max(floor, ...entries.map(entry => entry.n + 1))}`
    const text = insertBullet((current ?? '# Questions').split('\n'), formatQuestion({ ...question, id })).join('\n')

    if (held) return null

    written = { ...written, id }

    return text.endsWith('\n') ? text : `${text}\n`
  })

  return written
}

/** Adds the `Answered:` or `Closed:` line under a question's bullet; nothing when the file no longer has it. */
export async function settleInFile($: EngineInterface, path: string, id: string, settling: Settling, at: number) {
  await change($, path, current => {
    const lines = (current ?? '').split('\n')
    const first = lines.findIndex(line => line.startsWith(`- **${id}** (`))
    let last = first

    if (first === -1) return null

    while (/^\s+\S/.test(lines[last + 1] ?? '')) last += 1

    lines.splice(last + 1, 0, `  ${settling.word}: ${escapeField(settling.text)} (${dayOf(at)})`)

    return lines.join('\n')
  })
}

/** What the questions files of the worktrees hold: the open questions, the highest question number in any of them, the files read, and the files that could not be. */
export type Loaded = { open: Question[]; top: number; read: Set<string>; failures: string[] }

/** Loads the files of the worktrees. A file that cannot be read is left out of `read`, so the questions held for it stay as they are, and is named in `failures` with its cause. */
export async function loadQuestions($: EngineInterface, checkouts: readonly Checkout[]): Promise<Loaded> {
  const loaded: Loaded = { open: [], top: 0, read: new Set(), failures: [] }

  for (const checkout of checkouts) {
    const path = questionsPath(checkout)
    const text =
      path === null
        ? null
        : await readFile($, path).catch((error: unknown) => {
            loaded.failures.push(`${path}: ${messageOf(error)}`)

            return null
          })

    if (path === null || text === null) continue

    loaded.read.add(path)

    for (const entry of readEntries(text, checkout.path, path)) {
      loaded.top = Math.max(loaded.top, entry.n)

      if (entry.isWorkUnread) loaded.failures.push(`${path}: ${entry.question.id} has a Work: line that names no work, so it is read without it`)

      if (!entry.isSettled) loaded.open.push(entry.question)
    }
  }

  return loaded
}
