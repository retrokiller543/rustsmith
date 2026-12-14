import { continuation, idOf, prose, scanTasks } from '../plan'

const FILES = /\bfiles:/
const SPAN = /`([^`]*)`/g
const GROUP = /\{([^{}]*)\}/

/** Each task and step of a plan as one block of text, keyed by its ID (`T1.2`) or by its bold text (`Review`), in plan order. */
export function taskBlocks(text: string): Map<string, string> {
  const lines = prose(text).split('\n')
  const blocks = new Map<string, string>()

  for (const { at, last, indent, head } of scanTasks(lines)) {
    if (head === null) continue

    const opening = lines.slice(at, last + 1).map(line => line.trim()).join(' ')

    blocks.set(idOf(head).id, [opening, continuation(lines, last, indent)].filter(part => part !== '').join(' '))
  }

  return blocks
}

/** The text after `files:` up to the first semicolon outside backticks. */
function fileField(block: string): string {
  let ticked = false

  for (let at = 0; at < block.length; at++) {
    const char = block.charAt(at)

    if (char === '`') ticked = !ticked
    else if (char === ';' && !ticked) return block.slice(0, at)
  }

  return block
}

/** A code span with one `{a,b,c}` group expanded into one path per item. */
function expandGroup(span: string): string[] {
  const group = GROUP.exec(span)

  if (group === null) return [span]

  const before = span.slice(0, group.index)
  const after = span.slice(group.index + group[0].length)

  return (group[1] ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(item => item !== '')
    .map(item => `${before}${item}${after}`)
}

/** The paths a task block names after `files:`, groups expanded and duplicates dropped; empty when it has no `files:`. */
export function filesOf(block: string): string[] {
  const field = FILES.exec(block)

  if (field === null) return []

  const spans = [...fileField(block.slice(field.index + field[0].length)).matchAll(SPAN)]
  const paths = spans.flatMap(span => expandGroup((span[1] ?? '').trim()))

  return [...new Set(paths)]
}

/** The paths each task and step of a plan names, by its ID; empty for one without `files:`. */
export function filesByTask(text: string): Map<string, string[]> {
  return new Map([...taskBlocks(text)].map(([key, block]) => [key, filesOf(block)]))
}
