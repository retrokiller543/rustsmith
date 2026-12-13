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

/** A line as Markdown reads it: the quote and list markers it opens with, and what follows them. */
type SplitLine = { prefix: string; content: string }

/** A paragraph, item, heading or quoted line: the marks it opens with, those of them to be written out, and its inline Markdown. */
type InlineRun = { lead: string; marks: string; text: string }

const LINES = /[^\n]*\n|[^\n]+/g
const BLANK = /^[ \t]*$/
const CONTAINERS = /^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))[ \t]*)*/
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})(.*)$/
const FENCE_END = /^([ \t>]*)(`{3,}|~{3,})[ \t]*$/
const LANGUAGE = /^[\w+#.-]+/
const HEADING = /^#{1,6}(?:[ \t]+|$)/
const HEADING_END = /(?:^|[ \t])#+[ \t]*$/
const TOP_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/
const TOP_NUMBER = /^ ?([1-9]\d{0,8})\.[ \t]+$/
const QUOTED = /^[ \t]*>/
const ITEM_MARK = /[^ \t>]/
const INDENT = /^[ \t]*/
const INDENTED = /^(?: {4}| {0,3}\t)/
const MARKS_ONLY = /^[ \t>]*[-=*_+:|][-=*_+:| \t]*$/
const BLOCK_START = /^(?:<|`{3}|~{3})/
const RULE = /^-{3,}[ \t]*$/
const TABLE_LINE = /^\|.*\|[ \t]*$/
const TABLE_MARKS = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*$/
const ENTITY = /&#?[\p{L}\p{N}]+;/u
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g
const MASK = '\0'
const MASKS = /\0/g
const LINK_MASK = '\x01'
const LINK_MASKS = /\x01/g
const LABEL_MARKS = /[[\]\x01]/g
const LINK = /\[(?=\s*[^\s[\]])([^[\]]*)\]\(([^\s()<>\0]+)\)/g
const UNKNOWN = /[`\\${}^\p{Co}]|<(?![\s\d=-]|$)|!\[|\[!|\]:|(?<=\S)~|~~|%%|==(?=\S)/u
const URL_START = /(?:https?|ftp):\/\/|www\./i
const URL_BREAK = /[\0[*]|%[\da-f]{2}/i
const EDGE_UNDERSCORE = /(?<![\p{L}\p{N}_])_|_(?![\p{L}\p{N}_])/u
const STARS = /\*+/g
const TICKS = /`+/g
const SPACE = /^\s?$/
const EDGE = /^[\s\p{P}$+<=>^`|~\0\x01]?$/u
const KNOWN_PREFIX = /^[ \t]*(?:(?:> {0,4})+|(?:- {1,4})+| ?\d+\. {1,4})?$/
const TASK_BOX = /^\[[ xX]\](?=[ \t]|$)/
const BLANK_START = /^(?:[ \t]*\n)+/

/** A line as it is drawn, without its line break. */
function shown(line: string): string {
  return revealed(line).replace(/\n$/, '')
}

function splitLine(line: string): SplitLine {
  const prefix = CONTAINERS.exec(line)?.[0] ?? ''

  return { prefix, content: line.slice(prefix.length) }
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

/** Whether a bare URL runs into a code span or a link, whose marks it swallows, holds an escape, which may be drawn decoded, or a star, which cannot be told from one that ends emphasis. */
function hasUnclearUrl(masked: string): boolean {
  return masked.replace(LINK, '[').split(/[\s<]/).some(word => URL_BREAK.test(word.slice(URL_START.exec(word)?.index ?? word.length)))
}

/** Whether a code span that holds `](` stands behind a bracket that is still open, as a renderer may end a link inside it. */
function hasUnclearLabel(text: string): boolean {
  const marks = text.replace(CODE_SPAN, span => (span.includes('](') ? LINK_MASK : MASK)).match(LABEL_MARKS) ?? []
  let depth = 0

  for (const mark of marks) {
    if (mark === LINK_MASK && depth > 0) return true

    if (mark !== LINK_MASK) depth = Math.max(0, depth + (mark === '[' ? 1 : -1))
  }

  return false
}

/** Whether a paragraph, heading or table cell holds only inline Markdown known to be drawn in full: text, code spans, links without a title, and stars, which `withStars` writes out. */
function isInlineKnown(text: string): boolean {
  const masked = text.replace(CODE_SPAN, MASK)
  const unlinked = masked.replace(LINK, '$1')

  if (ENTITY.test(text) || UNKNOWN.test(masked) || hasUnclearUrl(masked) || hasUnclearLabel(text)) return false

  return !unlinked.includes('](') && !EDGE_UNDERSCORE.test(unlinked)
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

/** How many columns a line's opening blanks and markers take, with a tab reaching to the next fourth one. */
function columns(prefix: string): number {
  return Array.from(prefix).reduce((column, char) => column + (char === '\t' ? 4 - (column % 4) : 1), 0)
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

/** Lines as the paragraphs, items, headings and quoted lines whose inline Markdown is read on its own, which joined by line breaks are the lines. A line indented less than the item it goes on with is read alone, as renderers differ on where such an item ends. */
function inlineRuns(lines: readonly string[]): InlineRun[] {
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

function escaped(marks: string): string {
  return marks.replace(/./g, '\\$&')
}

/** The runs of stars in a text that open or close emphasis, by where they stand. Only a run no renderer can read otherwise counts: it stands at a space or a punctuation mark, and inside other emphasis only a space can come before an opening one or after a closing one. */
function emphasisIn(text: string): ReadonlyMap<number, 'open' | 'close'> {
  const found = new Map<number, 'open' | 'close'>()
  let open: { index: number; length: number }[] = []

  for (const { 0: run, index } of text.matchAll(STARS)) {
    const before = text.charAt(index - 1)
    const after = text.charAt(index + run.length)
    const opener = open.findLast(one => one.length === run.length)

    if (opener !== undefined && !SPACE.test(before) && (open[0] === opener ? EDGE : SPACE).test(after)) {
      found.set(opener.index, 'open').set(index, 'close')
      open = open.slice(0, open.indexOf(opener))
    } else if (run.length <= 3 && !SPACE.test(after) && (open.length === 0 ? EDGE : SPACE).test(before)) {
      open.push({ index, length: run.length })
    }
  }

  return found
}

/** A text with every star written out. Emphasis keeps its stars and shows them inside it, as `*\\*a\\**`, since two globs on a line read as emphasis too. */
function withStars(text: string): string {
  const emphasis = emphasisIn(text)

  return text.replace(STARS, (run, index: number) => {
    const role = emphasis.get(index)

    return `${role === 'open' ? run : ''}${escaped(run)}${role === 'close' ? run : ''}`
  })
}

/** A code span with its backticks shown inside it, as a command in backticks reads as code too. */
function withTicks(span: string): string {
  const longest = Math.max(...(span.match(TICKS) ?? []).map(run => run.length))
  const ticks = '`'.repeat(longest + 1)

  return `${ticks} ${span} ${ticks}`
}

/** Inline Markdown, its code spans masked, with the marks that would not be seen written out: stars, the brackets of a link, its target as code behind it, and the box of a task as code. */
function withMarks({ lead, marks, text }: InlineRun): string {
  const links: string[] = []
  const masked = text.replace(LINK, (link, label: string, target: string, at: number) => {
    const gap = text.charAt(at + link.length) === MASK ? ' ' : ''

    links.push(`[\\[${withStars(label)}\\]](${target}) \`⟨${target}⟩\`${gap}`)

    return LINK_MASK
  })
  const isRow = TABLE_LINE.test(masked.split('\n')[0] ?? '')
  const drawn = isRow ? masked.split('|').map(withStars).join('|') : withStars(masked)
  const boxed = ITEM_MARK.test(lead.replace(/#/g, '')) ? drawn.replace(TASK_BOX, '`$&`') : drawn
  let next = 0

  return `${lead}${marks === '' ? '' : `${escaped(marks)} `}${boxed.replace(LINK_MASKS, () => links[next++] ?? '')}`
}

/** A prose block as the Markdown to draw, in which every character of the block is seen or stands as the bullet, number, rule or table it can only be. */
function withShownMarks(text: string): string {
  const spans = text.match(CODE_SPAN) ?? []
  const runs = inlineRuns(text.replace(CODE_SPAN, MASK).split('\n'))
  let next = 0

  return runs.map(withMarks).join('\n').replace(MASKS, () => withTicks(spans[next++] ?? ''))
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
