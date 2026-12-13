import { columns, HEADING, inlineRuns, ITEM_MARK, splitLine, TABLE_LINE } from './exact-lines'
import { isInlineKnown, withShownMarks } from './exact-marks'
import { revealed } from './plan-text'
import type { Elements } from './shared'

/** How a block of an exact text is drawn: as Markdown known to show all of it, as the code of a fence, or as its own source. */
export type BlockKind = 'prose' | 'fence' | 'source'

/** A run of lines of an exact text, as stored, and the info string of a fence with its unseen characters named, empty for every other block. */
export type ExactBlock = { kind: BlockKind; text: string; info: string }

/** A block being gathered: the first top-level list number of its latest piece and the last one so far, null without one, the columns where the text of its open list items starts, outermost first, and whether its last line with text is a table row. */
type OpenBlock = ExactBlock & { firstNumber: number | null; lastNumber: number | null; itemColumns: readonly number[]; endsInRow: boolean }

/** A fence's opening line: what stands before it, its run of backticks or tildes, and its info string. */
type Fence = { prefix: string; run: string; info: string }

const LINES = /[^\n]*\n|[^\n]+/g
const BLANK = /^[ \t]*$/
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})(.*)$/
const FENCE_END = /^([ \t>]*)(`{3,}|~{3,})[ \t]*$/
const LANGUAGE = /^[\w+#.-]+/
const HEADING_END = /(?:^|[ \t])#+[ \t]*$/
const TOP_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/
const TOP_NUMBER = /^ ?([1-9]\d{0,8})\.[ \t]+$/
const QUOTED = /^[ \t]*>/
const INDENT = /^[ \t]*/
const INDENTED = /^(?: {4}| {0,3}\t)/
const MARKS_ONLY = /^[ \t>]*[-=*_+:|][-=*_+:| \t]*$/
const BLOCK_START = /^(?:<|`{3}|~{3})/
const RULE = /^-{3,}[ \t]*$/
const TABLE_MARKS = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*$/
const KNOWN_PREFIX = /^[ \t]*(?:(?:> {0,4})+|(?:- {1,4})+| ?\d+\. {1,4})?$/
const BLANK_START = /^(?:[ \t]*\n)+/

/** A line as it is drawn, without its line break. */
function shown(line: string): string {
  return revealed(line).replace(/\n$/, '')
}

function fenceOf(line: string): Fence | null {
  const { prefix, content } = splitLine(line)
  const [, run, info] = FENCE.exec(content) ?? []

  return run === undefined ? null : { prefix, run, info: (info ?? '').trim() }
}

function endsFence(line: string, { prefix, run }: Fence): boolean {
  const [, indent = '', end = ''] = FENCE_END.exec(line) ?? []

  return end.startsWith(run) && indent.length <= prefix.length + 3
}

/** Where a run of lines that pass a test, from `start` on, ends. */
function runEnd(lines: readonly string[], start: number, isIn: (line: string) => boolean): number {
  let end = start

  while (end < lines.length && isIn(shown(lines[end] ?? ''))) end += 1

  return end
}

/** Where the fence opening at `start` ends: after its closing line, where the quote it stands in ends, or at the end of the text. */
function fenceEnd(lines: readonly string[], start: number, fence: Fence): number {
  const isQuoted = fence.prefix.includes('>')
  const end = runEnd(lines, start + 1, line => !endsFence(line, fence) && (!isQuoted || QUOTED.test(line)))

  return endsFence(shown(lines[end] ?? ''), fence) ? end + 1 : end
}

/** The lines of a fence, with the blank lines around it, as a block. One that is never closed, holds nothing, or stands behind a quote or list marker is source, so its marks are seen. */
function fenceBlock(lines: readonly string[], fence: Fence): OpenBlock {
  const seen = lines.map(shown).filter(line => !isBlank(line))
  const isDrawn = seen.length > 2 && endsFence(seen.at(-1) ?? '', fence) && isBlank(fence.prefix)

  return { kind: isDrawn ? 'fence' : 'source', text: lines.join(''), info: isDrawn ? fence.info : '', firstNumber: null, lastNumber: null, itemColumns: [], endsInRow: false }
}

function isBlank(line: string): boolean {
  return BLANK.test(line)
}

/** Whether a line goes on with the piece above it: it is not blank and opens no heading, top-level list item or fence. */
function isWithin(line: string): boolean {
  return !isBlank(line) && !HEADING.test(line) && !TOP_ITEM.test(line) && fenceOf(line) === null
}

/** Where the piece of text opening at `start`, a line that is not blank, ends: after a heading, or where the next piece or a blank line stands. */
function pieceEnd(lines: readonly string[], start: number): number {
  return HEADING.test(shown(lines[start] ?? '')) ? start + 1 : runEnd(lines, start + 1, isWithin)
}

/** Whether the lines are a table with rows, none of which has more cells than the header, since those are dropped. */
function isTableKnown(lines: readonly string[]): boolean {
  const cells = lines.map(line => line.trim().slice(1, -1).split('|'))
  const width = cells[0]?.length ?? 0
  const isTable = lines.length > 2 && lines.every(line => TABLE_LINE.test(line)) && TABLE_MARKS.test(lines[1] ?? '')

  return isTable && cells[1]?.length === width && cells.every(row => row.length <= width && row.every(isInlineKnown))
}

/** Whether a line can be drawn by its markers: no mark that could underline the line above or stand for an empty item, no tag or fence, no closing `#`, no `+` or `*` as a bullet, since it is drawn as another one, a quote or heading less than four columns in and no heading in a numbered item, since those may be read as text, and a number only at the top level, since nested ones are renumbered. */
function isLineKnown(line: string): boolean {
  const { prefix, content } = splitLine(line)
  const isItem = ITEM_MARK.test(prefix)

  if (MARKS_ONLY.test(line) || MARKS_ONLY.test(content) || BLOCK_START.test(content) || (isItem && content === '')) return false

  if (HEADING.test(content) && HEADING_END.test(content)) return false

  if (HEADING.test(content) && (INDENTED.test(line) || /\d/.test(prefix))) return false

  if (INDENTED.test(line) && QUOTED.test(line)) return false

  return KNOWN_PREFIX.test(prefix) && (!/\d/.test(prefix) || TOP_NUMBER.test(prefix))
}

function indentOf(line: string): number {
  return columns(INDENT.exec(line)?.[0] ?? '')
}

/** The open list items a line stands in, by the columns where their text starts. */
function itemsAround(line: string, open: readonly number[]): readonly number[] {
  return open.filter(column => column <= indentOf(line))
}

/** Whether a line stands four columns or more into the item it belongs to, where it is code or the text of a paragraph. */
function isFarIn(line: string, open: readonly number[]): boolean {
  return indentOf(line) - (itemsAround(line, open).at(-1) ?? 0) > 3
}

/** The list items still open after the lines of a piece, given those open before it. A marker too far in is text, and a quote, a heading, a line below one or a first line further out closes an item. */
function itemsAfter(lines: readonly string[], before: readonly number[]): readonly number[] {
  let open = itemsAround(lines[0] ?? '', before)
  let isBelowHeading = false

  for (const line of lines) {
    const { prefix, content } = splitLine(line)
    const isHeading = HEADING.test(content)

    if (ITEM_MARK.test(prefix) && !isFarIn(line, open)) open = [...itemsAround(line, open), columns(prefix)]
    else if (QUOTED.test(line) || isHeading || isBelowHeading) open = itemsAround(line, open)

    isBelowHeading = isHeading
  }

  return open
}

/** Whether a line may be read as indented code: one far in right below a heading, a quote or a line without text, where renderers may see no paragraph that goes on. */
function isCodeLike(line: string, at: number, lines: readonly string[]): boolean {
  const above = lines[at - 1] ?? ''
  const { content } = splitLine(above)

  return at > 0 && INDENTED.test(line) && (content === '' || HEADING.test(content) || QUOTED.test(above))
}

/** The top-level list numbers of a piece, in order. */
function numbersOf(lines: readonly string[]): number[] {
  return lines.flatMap(line => TOP_NUMBER.exec(splitLine(line).prefix)?.[1] ?? []).map(Number)
}

/** Whether the top-level list numbers of a piece count up by one, and from 1 where they start below another line, which takes any other number for text. */
function isConsecutive(lines: readonly string[]): boolean {
  const numbers = numbersOf(lines)
  const first = numbersOf(lines.slice(0, 1))[0] ?? 1

  return numbers.every((number, at) => number === first + at)
}

/** Whether a piece holds only Markdown known to be drawn in full, whatever stands around it. */
function isKnown(lines: readonly string[]): boolean {
  if (lines.length === 1 && RULE.test(lines[0] ?? '')) return true

  if (isTableKnown(lines)) return true

  return lines.length > 0 && lines.every(isLineKnown) && !lines.some(isCodeLike) && isConsecutive(lines) && inlineRuns(lines).every(run => isInlineKnown(run.text))
}

/** A piece of text as a block of its own. Indented text is prose only where it continues a list item, as it is code elsewhere. */
function pieceBlock(pieceLines: readonly string[], open: OpenBlock | undefined): OpenBlock {
  const lines = pieceLines.map(shown).filter(line => !isBlank(line))
  const numbers = numbersOf(lines)
  const openItems = open?.kind === 'prose' ? open.itemColumns : []

  return {
    kind: !isFarIn(lines[0] ?? '', openItems) && isKnown(lines) ? 'prose' : 'source',
    text: pieceLines.join(''),
    info: '',
    firstNumber: numbers[0] ?? null,
    lastNumber: numbers.at(-1) ?? null,
    itemColumns: itemsAfter(lines, openItems),
    endsInRow: TABLE_LINE.test(lines.at(-1) ?? ''),
  }
}

/** Whether a block can be drawn as one with the open block above it. In prose, a list number must follow the one before it in an open list or be 1, or it would be renumbered or read as text, and nothing goes on below a table, where it could be read as a row, also behind a line of tabs. */
function isContinuation(open: OpenBlock, block: OpenBlock): boolean {
  const isNextNumber = block.firstNumber === null || block.firstNumber === (open.lastNumber ?? 0) + 1

  return open.kind === block.kind && (block.kind === 'source' || (block.kind === 'prose' && isNextNumber && !open.endsInRow))
}

function joined(open: OpenBlock, block: OpenBlock): OpenBlock {
  return { ...block, text: open.text + block.text, lastNumber: block.lastNumber ?? (block.itemColumns.length > 0 ? open.lastNumber : null) }
}

/**
 * An exact text cut into blocks, which joined are the whole text. Only Markdown known to be drawn in
 * full is `prose`: headings, lists, quotes, rules, even tables, and the inline marks `isInlineKnown`
 * names. Anything else is `source`, also what nobody thought of, so it is seen as written. Blank lines
 * belong to the block above them, or to the first one where they open the text. Each block is to be
 * drawn as an element of its own, so nothing in one changes how another is read.
 */
export function exactBlocks(text: string): ExactBlock[] {
  const lines = text.match(LINES) ?? []
  const blocks: OpenBlock[] = []
  let at = 0

  while (at < lines.length) {
    const open = blocks.at(-1)
    const first = runEnd(lines, at, isBlank)
    const fence = fenceOf(shown(lines[first] ?? ''))
    const end = runEnd(lines, fence === null ? pieceEnd(lines, first) : fenceEnd(lines, first, fence), isBlank)
    const block = fence === null ? pieceBlock(lines.slice(at, end), open) : fenceBlock(lines.slice(at, end), fence)

    if (open !== undefined && isContinuation(open, block)) blocks[blocks.length - 1] = joined(open, block)
    else blocks.push(block)

    at = end
  }

  return blocks.map(({ kind, text: drawn, info }) => ({ kind, text: drawn, info }))
}

function drawnBlock({ Box, Text, Markdown, Code }: Elements, { kind, text, info }: ExactBlock) {
  const drawn = revealed(text).trimEnd().replace(BLANK_START, '')

  switch (kind) {
    case 'prose':
      return <Markdown text={withShownMarks(drawn)} />
    case 'source':
      return <Code source={drawn} />
    case 'fence':
      return (
        <Box flexDirection="column">
          {info !== '' && <Text dimColor>{info}</Text>}
          <Code source={drawn.split('\n').slice(1, -1).join('\n')} language={LANGUAGE.exec(info)?.[0]} />
        </Box>
      )
  }
}

/** A text the person approves as it is stored, drawn so that nothing in it is hidden: link targets and the marks of Markdown are written out, characters that are not seen are named, and Markdown not known to be drawn in full is shown as its source. */
export function exactText(elements: Elements, text: string) {
  const { Box, Text } = elements

  if (revealed(text).trim() === '') return <Text dimColor>This text is blank.</Text>

  return (
    <Box flexDirection="column" rowGap={1}>
      {exactBlocks(text).map(block => drawnBlock(elements, block))}
    </Box>
  )
}
