import type { EngineInterface } from 'claude-code'

import type { Question } from '../../../types'
import { messageOf } from '../errors'
import { questionSection } from '../plan'
import { queue } from '../queue'
import type { Checkout } from '../state'
import { checkoutAt } from '../state'

const PLANS_DIR = 'docs/plans'
const HEADING = '## Open questions'
const WRITE_ATTEMPTS = 5
const OPTION_SEPARATOR = ' · '
const HEAD = /^- \*\*Q(\d+)\*\* \(asked (\d{4}-\d{2}-\d{2})\): (.*)$/
const FIELD = /^(Options|Context|Answered|Closed): ?(.*)$/
const MARKDOWN = /[\\`*_[\]<>#|·]/g
const ESCAPED = /\\([\\`*_[\]<>#|·])/g

/** One bullet of a questions file as read back. */
type Entry = { n: number; question: Question; isSettled: boolean }

/** How a question is settled in its file: an answer from Send, or the agent's reason for closing it. */
export type Settling = { word: 'Answered' | 'Closed'; text: string }

/** Runs file work one piece at a time, so two writes of this session never interleave. */
export const serially = queue()

function switchKey(repo: string): string {
  return `workflow:questions-in-files:${repo}`
}

/** Whether a repository's questions are written to files: on unless `/work questions off` switched it off. */
export async function storesQuestions($: EngineInterface, repo: string): Promise<boolean> {
  return (await $.store.get(switchKey(repo))) !== false
}

/** Switches a repository's questions files on or off, across sessions. */
export async function setStoresQuestions($: EngineInterface, repo: string, isOn: boolean) {
  await $.store.set(switchKey(repo), isOn)
}

function branchFile(checkout: Checkout): string | null {
  return checkout.branch === null ? null : `${checkout.path}/${PLANS_DIR}/questions/${checkout.branch.replaceAll('/', '+')}.md`
}

function planFile(checkout: Checkout): string | null {
  return checkout.plan === null ? null : `${checkout.path}/${PLANS_DIR}/${checkout.plan.slug}/questions.md`
}

/** The file a worktree's questions go to: its plan's `questions.md`, else one named for its branch; null on a detached HEAD without a plan. */
export function questionsPath(checkout: Checkout): string | null {
  return planFile(checkout) ?? branchFile(checkout)
}

/** Every file of a worktree that may hold questions. */
function candidates(checkout: Checkout): string[] {
  return [planFile(checkout), branchFile(checkout)].flatMap(path => path ?? [])
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** A field on one line with its markdown characters backslash-escaped, so it reads back as written and cannot pass for the file's structure. */
function escapeField(text: string): string {
  return oneLine(text).replace(MARKDOWN, '\\$&')
}

function unescapeField(text: string): string {
  return text.replace(ESCAPED, '$1')
}

function dayOf(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

/** The bullet a question is written as. */
export function formatQuestion(question: Question): string {
  const lines = [`- **${question.id}** (asked ${dayOf(question.askedAt)}): ${escapeField(question.text)}`]

  if (question.options.length > 0) lines.push(`  Options: ${question.options.map(escapeField).join(OPTION_SEPARATOR)}`)

  if (question.context !== '') lines.push(`  Context: ${escapeField(question.context)}`)

  return lines.join('\n')
}

/** The fields of a bullet: the question's own text (`Text`, continued over wrapped lines) and the four labelled lines below it. */
type FieldName = 'Text' | 'Options' | 'Context' | 'Answered' | 'Closed'

function isFieldName(name: string | undefined): name is Exclude<FieldName, 'Text'> {
  return name === 'Options' || name === 'Context' || name === 'Answered' || name === 'Closed'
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

function readEntry({ head, fields }: Bullet, worktree: string, file: string): Entry {
  const n = Number(head[1])

  return {
    n,
    isSettled: fields.has('Answered') || fields.has('Closed'),
    question: {
      id: `Q${n}`,
      text: unescapeField(joinWords(head[3], fields.get('Text'))),
      context: unescapeField(fields.get('Context') ?? ''),
      worktree,
      options: (fields.get('Options') ?? '')
        .split(OPTION_SEPARATOR)
        .filter(option => option !== '')
        .map(unescapeField),
      askedAt: Date.parse(head[2] ?? ''),
      file,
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

async function put($: EngineInterface, path: string, text: string, version: number | undefined): Promise<boolean> {
  if (version === undefined) return $.fs.write(path, text).then(() => true)

  return (await $.fs.write(path, text, { ifVersion: version })).isSet
}

/**
 * Writes at the version the file was read at; false when another writer got there first. A file with no version
 * is written unconditionally. A write that rejects may have left the file part written, or have written nothing
 * because another session's write came first. The file is read again: when it is empty or holds a prefix of this
 * text, it is a torn write of this one and is written once more at its current version, as the engine advises.
 * Otherwise another session changed it, and the answer is false, so the caller reads it again and edits anew.
 */
async function writeAt($: EngineInterface, path: string, text: string, version: number | undefined): Promise<boolean> {
  return put($, path, text, version).catch(async error => {
    const current = await $.fs.stat(path).catch(() => null)
    const held = current === null ? null : await readFile($, path).catch(() => null)

    if (current === null || held === null) throw error

    return held === '' || text.startsWith(held) ? put($, path, text, current.version) : false
  })
}

/**
 * Reads a file, lets `edit` make its new text, and writes it only if no one changed the file since the read;
 * otherwise it reads again and retries, up to five times, then rejects. `edit` answers null to leave the file alone.
 * The write is conditional and lands in the file itself, not through a temporary one: another session's change
 * is never overwritten, at the price that a reader may see the file part written.
 */
async function change($: EngineInterface, path: string, edit: (text: string | null) => string | null) {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    const isThere = await $.fs.exists(path)
    const version = isThere ? (await $.fs.stat(path)).version : 0
    const text = isThere ? await $.fs.read(path) : null
    const edited = edit(text)

    if (edited === null || (await writeAt($, path, edited, version))) return
  }

  throw new Error(`${path} kept changing; gave up after ${WRITE_ATTEMPTS} tries`)
}

/** The worktree's questions file, when its questions are written to files: the worktree must be a known checkout whose repository has the switch on. */
export async function fileFor($: EngineInterface, worktree: string | null): Promise<string | null> {
  const home = worktree === null ? null : checkoutAt(worktree)

  return home === null || !(await storesQuestions($, home.repo)) ? null : questionsPath(home)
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

/** What the files of the worktrees hold: the open questions, the highest question number in any of them, the files read, and the files that could not be. */
export type Loaded = { open: Question[]; top: number; read: Set<string>; failures: string[] }

/** Loads the files of the worktrees. A file that cannot be read is left out of `read`, so the questions held for it stay as they are, and is named in `failures` with its cause. */
export async function loadQuestions($: EngineInterface, checkouts: readonly Checkout[]): Promise<Loaded> {
  const loaded: Loaded = { open: [], top: 0, read: new Set(), failures: [] }

  for (const checkout of checkouts) {
    for (const path of candidates(checkout)) {
      const text = await readFile($, path).catch((error: unknown) => {
        loaded.failures.push(`${path}: ${messageOf(error)}`)

        return null
      })

      if (text === null) continue

      loaded.read.add(path)

      for (const entry of readEntries(text, checkout.path, path)) {
        loaded.top = Math.max(loaded.top, entry.n)

        if (!entry.isSettled) loaded.open.push(entry.question)
      }
    }
  }

  return loaded
}
