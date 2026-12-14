import { branchNames, maskFences, parsePlan, TASK_START } from '../plan'
import { parseStacks } from './stacks'

/** Where a line ends for a regex with the `m` flag, as the readers of a plan use them; each line keeps its end. */
const LINE_STARTS = /(?<=[\n\r\u2028\u2029])/
const DEVIATIONS = /^## Deviations\s*$/
const SECTION_END = /^#{1,2}\s/
const MARK = /^(\s*- \[)[xX]/
const HEADING = /^#{1,6}\s/
/** Stands for the default branch, which does not matter when two texts are compared. */
const ANY_BASE = 'default-branch'

/** The part of a plan that is frozen once approved: ticks blanked, the first `## Deviations` section and the blank lines before every heading left out, fenced code kept as it is. */
export function frozenPart(text: string): string {
  const plain = text.replaceAll('\r\n', '\n')
  const masked = maskFences(plain).split(LINE_STARTS)
  const open = masked.findIndex(line => DEVIATIONS.test(line))
  const next = masked.findIndex((line, at) => at > open && SECTION_END.test(line))
  const stop = next === -1 ? masked.length : next
  const kept: string[] = []

  for (const [at, line] of plain.split(LINE_STARTS).entries()) {
    const shown = masked[at] ?? ''

    if (open !== -1 && at >= open && at < stop) continue

    while (HEADING.test(shown) && kept.at(-1)?.trim() === '') kept.pop()

    kept.push(TASK_START.test(shown.trimEnd()) ? line.replace(MARK, '$1 ') : line)
  }

  return kept.join('').trimEnd()
}

/** What the readers of a plan take from its whole text, `## Deviations` included: its tasks without their ticks, its open questions, every `**Branch:**` line and its stacks. */
function readingOf(text: string): string {
  const { tasks, questions } = parsePlan('', text)

  return JSON.stringify([tasks.map(task => ({ ...task, done: false })), questions, branchNames(text), parseStacks(text, ANY_BASE)])
}

/** Whether `next` differs from the approved plan only in ticks and in the prose under `## Deviations`. A task, branch, stack or open question written there would be read as part of the plan, so it is refused. */
export function isAllowedEdit(approved: string, next: string): boolean {
  return frozenPart(approved) === frozenPart(next) && readingOf(approved) === readingOf(next)
}

/** The fields of an Edit call that change the text. */
export type TextEdit = { old_string: string; new_string: string; replace_all?: boolean }

/** The texts a file may hold after an Edit: none when the text to replace is not in it as given, and two for a deletion, since the tool may take the line break after it along. */
export function textsAfter(held: string, { old_string: old, new_string: next, replace_all: isAll }: TextEdit): string[] {
  const olds = next === '' && !old.endsWith('\n') ? [old, `${old}\n`] : [old]

  return olds.filter(one => held.includes(one)).map(one => (isAll === true ? held.replaceAll(one, () => next) : held.replace(one, () => next)))
}
