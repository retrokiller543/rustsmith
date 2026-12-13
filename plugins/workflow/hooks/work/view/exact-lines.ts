/** A line as Markdown reads it: the quote and list markers it opens with, and what follows them. */
type SplitLine = { prefix: string; content: string }

/** A paragraph, item, heading or quoted line: the marks it opens with, those of them to be written out, and its inline Markdown. */
export type InlineRun = { lead: string; marks: string; text: string }

const CONTAINERS = /^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))[ \t]*)*/
export const HEADING = /^#{1,6}(?:[ \t]+|$)/
export const ITEM_MARK = /[^ \t>]/
export const TABLE_LINE = /^\|.*\|[ \t]*$/

export function splitLine(line: string): SplitLine {
  const prefix = CONTAINERS.exec(line)?.[0] ?? ''

  return { prefix, content: line.slice(prefix.length) }
}

/** How many columns a line's opening blanks and markers take, with a tab reaching to the next fourth one. */
export function columns(prefix: string): number {
  return Array.from(prefix).reduce((column, char) => column + (char === '\t' ? 4 - (column % 4) : 1), 0)
}

/** Lines as the paragraphs, items, headings and quoted lines whose inline Markdown is read on its own, which joined by line breaks are the lines. A line indented less than the item it goes on with is read alone, as renderers differ on where such an item ends. */
export function inlineRuns(lines: readonly string[]): InlineRun[] {
  const runs: InlineRun[] = []
  let margin = Number.POSITIVE_INFINITY

  for (const line of lines) {
    const { prefix, content } = splitLine(line)
    const heading = HEADING.exec(content)?.[0] ?? ''
    const width = columns(prefix)
    const isPlain = prefix.trim() === '' && heading === ''
    const last = runs.at(-1)

    if (last !== undefined && isPlain && content !== '' && width >= margin) {
      runs[runs.length - 1] = { ...last, text: `${last.text}\n${line}` }
      continue
    }

    runs.push({ lead: prefix + heading, marks: prefix.replace(/[^>]/g, '') + heading.trim(), text: content.slice(heading.length) })
    margin = isPlain ? 0 : width

    if (heading !== '' || content === '') margin = Number.POSITIVE_INFINITY
  }

  return runs
}
