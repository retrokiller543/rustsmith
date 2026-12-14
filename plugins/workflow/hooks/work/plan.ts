import type { EngineInterface } from 'claude-code'

import type { PlanProgress, PlanTask, Tier } from './state'
import { filesByTask } from './tasks/files'

const PLANS_DIR = 'docs/plans'
/** The start of a task line: its indent, its mark, and what follows the opening bold, which may be all of it or only the first line of a title that wraps. */
export const TASK_START = /^(\s*)- \[([ xX])\] \*\*(.*)$/
const BOLD_CLOSE = /^(.+?)\*\*(.*)$/
/** The pattern of a task or step ID (`T3`, `T1.2`), for building the regexes that find one. */
export const TASK_ID_SOURCE = 'T\\d+(?:\\.\\d+)*'
/** A task or step ID alone (`T3`, `T1.2`). */
export const UNIT_ID = new RegExp(`^${TASK_ID_SOURCE}$`)
const ID_AND_TITLE = new RegExp(`^(${TASK_ID_SOURCE})\\s*[—–-]\\s*(.+)$`)
const TIER = /\btier:\s*(junior|standard|senior)\b/
const DEPENDS = /\bdepends on:\s*([T\d.,\s]+)/
const TASK_ID = new RegExp(TASK_ID_SOURCE, 'g')
const BULLET = /^(\s*)(?:[-*]|\d+\.)\s+(.+)$/
const SETTLED = /^none\.?$|answered:|^~~/i
const BOLD_LEAD = /^(\*\*|__)(?=\S)(.+?)(?<=\S)\1/
const FIRST_QUESTION = /^[\s\S]*?\?(?=\s|$)/
const SEPARATORS = /^[\s.:,;—–-]+/
const OWNER = /^\s*\(([^)]*)\)/
/** A `**Branch:**` line and the name on it, without the punctuation of a text that goes on after it. Global: use it with `matchAll`. */
const BRANCH_LINES = /^\*\*Branch:\*\*\s*(\S+?)[,;:.]*(?!\S)/gm
/** A fenced code block: it closes on a fence of the same character at least as long as the one that opened it, or at the end of the text. Global: use it with `replace`. */
const FENCED = /^ {0,3}((`|~)\2{2,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1\2*[^\S\n]*$|(?![\s\S]))/gm

/** The ID and title of a task line's bold text: `T1.2 — Panel` is T1.2 and Panel; any other text (`Review`) is its own ID, with no title. */
export function idOf(head: string): { id: string; title: string } {
  const named = ID_AND_TITLE.exec(head.trim())

  return { id: named?.[1] ?? head.trim(), title: named?.[2]?.trim() ?? '' }
}

function readTask(mark: string, head: string, rest: string, parent: string | null): PlanTask {
  const dependsOn = DEPENDS.exec(rest)?.[1]?.replace(/[.,\s]+$/, '').match(TASK_ID) ?? []

  return {
    ...idOf(head),
    done: mark !== ' ',
    tier: (TIER.exec(rest)?.[1] as Tier | undefined) ?? 'standard',
    dependsOn,
    parent,
  }
}

/** The plan without its fenced code blocks, whose examples are neither questions nor tasks, and with Windows line ends made plain ones. */
export function prose(text: string): string {
  return text.replaceAll('\r\n', '\n').replace(FENCED, '')
}

/** The text with its fenced code blocks overwritten by spaces, so every line and position stays where it is. */
export function maskFences(text: string): string {
  return text.replace(FENCED, block => block.replace(/./g, ' '))
}

/** The branch of each `**Branch:**` line outside code fences, in order. */
export function branchNames(text: string): string[] {
  return [...prose(text).matchAll(BRANCH_LINES)].flatMap(line => line[1] ?? [])
}

/** The branch a plan is for, named by its first `**Branch:**` line outside code fences, or null. */
export function branchOf(text: string): string | null {
  return branchNames(text)[0] ?? null
}

/** The text under the first `## <heading>`, without fenced code blocks; null when the plan has no such heading. */
export function sectionOf(text: string, heading: string): string | null {
  return new RegExp(`^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(prose(text))?.[1] ?? null
}

/** Each bullet of a section as one line, with the indented lines below it (wrapped text, nested lists) joined on. */
export function bullets(section: string): string[] {
  const found: string[][] = []
  let indent: number | null = null
  let isOpen = false

  for (const line of section.split('\n')) {
    const bullet = BULLET.exec(line)
    const depth = line.length - line.trimStart().length

    if (bullet !== null && (indent === null || (bullet[1]?.length ?? 0) <= indent)) {
      indent = bullet[1]?.length ?? 0
      isOpen = true
      found.push([bullet[2] ?? ''])
    } else if (isOpen && line.trim() !== '') {
      isOpen = depth > (indent ?? 0)

      if (isOpen) found[found.length - 1]?.push(line)
    }
  }

  return found.map(lines => lines.map(line => line.trim()).join(' '))
}

/** The text under `## Open questions`, without fenced code blocks; empty when the heading is missing. */
export function questionSection(text: string): string {
  return sectionOf(text, 'Open questions') ?? ''
}

/** Every bullet under `## Open questions`, answered or not, each as one line. */
export function questionBullets(text: string): string[] {
  return bullets(questionSection(text))
}

/** The bullets under `## Open questions` that are neither "None", struck through, nor marked `Answered:`. */
export function openQuestions(text: string): string[] {
  return questionBullets(text).filter(question => !SETTLED.test(question))
}

/** One open question taken apart: what is asked, who answers it, and the background that goes with it. */
export type QuestionParts = { question: string; owner: string | null; context: string }

/** Splits the rest of a bullet after its question into the owner in parentheses, if it opens with one, and the background. */
function ownerAndContext(rest: string): { owner: string | null; context: string } {
  const owner = OWNER.exec(rest)
  const name = owner?.[1]?.trim() ?? ''

  return { owner: name === '' ? null : name, context: rest.slice(owner?.[0].length ?? 0).replace(SEPARATORS, '').trim() }
}

/** Splits an open question as `openQuestions` returns it: a bold lead is the question, else the text through its first `?`, else all of it. */
export function splitQuestion(bullet: string): QuestionParts {
  const text = bullet.trim()
  const bold = BOLD_LEAD.exec(text)
  const sentence = bold === null ? FIRST_QUESTION.exec(text) : null

  if (bold !== null) return { question: (bold[2] ?? '').trim(), ...ownerAndContext(text.slice(bold[0].length)) }

  if (sentence !== null) return { question: sentence[0].trim(), ...ownerAndContext(text.slice(sentence[0].length)) }

  return { question: text, owner: null, context: '' }
}

/** Whether `line` still wraps the task line at `indent`: not blank, indented past it and no task line. */
function isWrapped(line: string, indent: number): boolean {
  const depth = line.length - line.trimStart().length

  return line.trim() !== '' && depth > indent && !TASK_START.test(line)
}

/** The lines right below line `from` that are indented past `indent` and are not task lines: where a task's fields may wrap. */
export function continuation(lines: readonly string[], from: number, indent: number): string {
  const wrapped: string[] = []

  for (const line of lines.slice(from + 1)) {
    if (!isWrapped(line, indent)) break

    wrapped.push(line.trim())
  }

  return wrapped.join(' ')
}

/** Where the bold title of joined lines closes: the first `**` that follows a non-space character and closes no bold that opened inside the text, as Markdown reads it. A `**` that follows a space opens one, so the `**Note:**` of a line below an unclosed title does not close the title either. */
function closingBold(text: string): { head: string; rest: string } | null {
  let depth = 0

  for (const { index } of text.matchAll(/\*\*/g)) {
    if (/\s/.test(text[index - 1] ?? ' ')) depth += 1
    else if (depth > 0) depth -= 1
    else return { head: text.slice(0, index), rest: text.slice(index + 2) }
  }

  return null
}

/** One task line as the plan's readers find it: where it starts and where its bold text closes, its indent and mark, its bold text (null when it never closes), and the rest of the task after it, wrapped lines included. */
export type TaskLine = { at: number; last: number; indent: number; mark: string; head: string | null; rest: string }

/** Every task line of `lines`. A bold title that closes on its own line is read as it stands. Otherwise it joins the lines below it that are indented past the task line, not blank and no task line themselves, until it closes (see `closingBold`); one that never closes has a null `head`. */
export function scanTasks(lines: readonly string[]): TaskLine[] {
  const found: TaskLine[] = []

  for (const [at, line] of lines.entries()) {
    const start = TASK_START.exec(line)

    if (start === null) continue

    const [, margin = '', mark = ' ', opened = ''] = start
    const indent = margin.length
    let text = opened
    let last = at
    const own = BOLD_CLOSE.exec(text)
    let closed = own === null ? null : { head: own[1] ?? '', rest: own[2] ?? '' }

    while (closed === null) {
      const next = lines[last + 1] ?? ''
      if (!isWrapped(next, indent)) break

      text = `${text} ${next.trim()}`
      last += 1
      closed = closingBold(text)
    }

    found.push({
      at,
      last,
      indent,
      mark,
      head: closed?.head ?? null,
      rest: closed === null ? '' : `${closed.rest} ${continuation(lines, last, indent)}`,
    })
  }

  return found
}

/** The task lines of a plan: tasks, and the steps indented under a task, each naming its task as `parent`. */
function readTasks(text: string): PlanTask[] {
  const tasks: PlanTask[] = []
  let top: { indent: number; id: string } | null = null

  for (const { indent, mark, head, rest } of scanTasks(prose(text).split('\n'))) {
    if (head === null) continue

    const isStep = top !== null && indent > top.indent
    const task = readTask(mark, head, rest, isStep ? (top?.id ?? null) : null)

    if (!isStep) top = { indent, id: task.id }

    tasks.push(task)
  }

  return tasks
}

/** The tasks and steps one implementer builds: every step, and every task without steps. */
export function workUnits(tasks: readonly PlanTask[]): PlanTask[] {
  return tasks.filter(task => !tasks.some(step => step.parent === task.id))
}

export function parsePlan(slug: string, text: string): PlanProgress {
  const tasks = readTasks(text)
  const units = workUnits(tasks)

  return { slug, done: units.filter(task => task.done).length, total: units.length, tasks, questions: openQuestions(text), files: filesByTask(text) }
}

/** The folder a checkout keeps its plans in. */
export function plansDir(root: string): string {
  return `${root}/${PLANS_DIR}`
}

/** The copy of a plan in a worktree: `docs/plans/<slug>/plan.md` of it. */
export function copyIn(worktree: string, slug: string): string {
  return `${plansDir(worktree)}/${slug}/plan.md`
}

/** Reads one candidate plan.md for `findPlan`: its text, or null to pass over it. */
export type PlanReader = (path: string) => Promise<string | null>

/** The newest plan under `docs/plans/` that is for the branch (`branchOf`), each candidate read with `read`; by default a plan that cannot be read is passed over. */
export async function findPlan($: EngineInterface, root: string, branch: string | null, read: PlanReader = path => $.fs.read(path).catch(() => null)): Promise<PlanProgress | null> {
  const dir = plansDir(root)
  const entries = branch === null ? [] : await $.fs.list(dir).catch(() => [])
  const slugs = entries
    .filter(entry => entry.kind === 'dir')
    .map(entry => entry.name)
    .sort()
    .reverse()

  for (const slug of slugs) {
    const text = await read(`${dir}/${slug}/plan.md`)

    if (text !== null && branchOf(text) === branch) return parsePlan(slug, text)
  }

  return null
}
