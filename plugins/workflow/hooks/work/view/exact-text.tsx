import { revealed } from './plan-text'
import type { Elements } from './shared'

/** How a block of an exact text is drawn: as Markdown known to show all of it, as the code of a fence, or as its own source. */
export type BlockKind = 'prose' | 'fence' | 'source'

/** A run of lines of an exact text, as stored, and the info string of a fence with its unseen characters named, empty for every other block. */
export type ExactBlock = { kind: BlockKind; text: string; info: string }

/** A block being gathered: the first top-level list number of its latest piece and the last one so far, null without one, whether it holds a list item, and whether its last line is a table row. */
type OpenBlock = ExactBlock & { firstNumber: number | null; lastNumber: number | null; hasList: boolean; endsInRow: boolean }

/** A fence's opening line: what stands before it, its run of backticks or tildes, and its info string. */
type Fence = { prefix: string; run: string; info: string }

/** A line as Markdown reads it: the quote and list markers it opens with, and what follows them. */
type SplitLine = { prefix: string; content: string }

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
const LINK = /\[(?=\s*[^\s[\]])([^[\]]*)\]\(([^\s()<>\0]+)\)/g
const UNKNOWN = /[`\\${}^\p{Co}]|<(?![\s\d=-]|$)|!\[|\[!|\]:|(?<=\S)~|~~|%%|==(?=\S)/u
const URL_START = /(?:https?|ftp):\/\/|www\./i
const URL_BREAK = /[\0[]|%[\da-f]{2}/i
const EDGE_UNDERSCORE = /(?<![\p{L}\p{N}_])_|_(?![\p{L}\p{N}_])/u
const STARS = /\*+/g
const WORD = /[\p{L}\p{N}]/u
const TASK_MARK = new RegExp(`(${CONTAINERS.source})(\\[[ xX]\\])(?=[ \\t]|$)`, 'gm')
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

  return { kind: isDrawn ? 'fence' : 'source', text: lines.join(''), info: isDrawn ? fence.info : '', firstNumber: null, lastNumber: null, hasList: false, endsInRow: false }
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

/** Whether each run of stars opens or closes emphasis around whole words, or stands alone between spaces; any other star could vanish, as in `2*3*4`. */
function hasPairedStars(text: string): boolean {
  const open: number[] = []

  for (const { 0: run, index } of text.matchAll(STARS)) {
    const before = text.charAt(index - 1)
    const after = text.charAt(index + run.length)
    const isAfterSpace = before.trim() === ''
    const isBeforeSpace = after.trim() === ''

    if (!isAfterSpace && !WORD.test(after) && open.at(-1) === run.length) open.pop()
    else if (!isBeforeSpace && !WORD.test(before) && run.length <= 3) open.push(run.length)
    else if (!isAfterSpace || !isBeforeSpace) return false
  }

  return open.length === 0
}

/** Whether a bare URL runs into a code span or a link, whose marks it swallows, or holds an escape, which may be drawn decoded. */
function hasUnclearUrl(masked: string): boolean {
  return masked.replace(LINK, '[').split(/[\s<]/).some(word => URL_BREAK.test(word.slice(URL_START.exec(word)?.index ?? word.length)))
}

/** Whether a paragraph, heading or table cell holds only inline Markdown known to be drawn in full: text, code spans, links without a title, and emphasis with stars. */
function isInlineKnown(text: string): boolean {
  const masked = text.replace(CODE_SPAN, MASK)
  const unlinked = masked.replace(LINK, '$1')

  if (ENTITY.test(text) || UNKNOWN.test(masked) || hasUnclearUrl(masked)) return false

  return !unlinked.includes('](') && !EDGE_UNDERSCORE.test(unlinked) && hasPairedStars(unlinked)
}

/** Whether the lines are a table with rows, none of which has more cells than the header, since those are dropped. */
function isTableKnown(lines: readonly string[]): boolean {
  const cells = lines.map(line => line.trim().slice(1, -1).split('|'))
  const width = cells[0]?.length ?? 0
  const isTable = lines.length > 2 && lines.every(line => TABLE_LINE.test(line)) && TABLE_MARKS.test(lines[1] ?? '')

  return isTable && cells[1]?.length === width && cells.every(row => row.length <= width && row.every(isInlineKnown))
}

/** Whether a line can be drawn by its markers: no mark that could underline the line above or stand for an empty item, no tag or fence, no closing `#`, and a number only at the top level, since nested ones are renumbered. */
function isLineKnown(line: string): boolean {
  const { prefix, content } = splitLine(line)
  const isItem = ITEM_MARK.test(prefix)

  if (MARKS_ONLY.test(line) || BLOCK_START.test(content) || (isItem && content === '')) return false

  if (HEADING.test(content) && HEADING_END.test(content)) return false

  return !/\d/.test(prefix) || TOP_NUMBER.test(prefix)
}

/** The lines of a piece as the paragraphs, items and headings whose inline Markdown is read on its own. A line indented less than the item it goes on with is read alone, as renderers differ on where such an item ends. */
function inlineRuns(lines: readonly string[]): string[] {
  const runs: string[] = []
  let margin = Number.POSITIVE_INFINITY

  for (const line of lines) {
    const { prefix, content } = splitLine(line)
    const width = prefix.replaceAll('\t', '    ').length
    const isHeading = HEADING.test(content)
    const isPlain = prefix.trim() === '' && !isHeading

    if (isPlain && width >= margin) {
      runs.push(`${runs.pop() ?? ''}\n${content}`)
      continue
    }

    runs.push(content.replace(HEADING, ''))
    margin = isPlain ? 0 : width

    if (isHeading) margin = Number.POSITIVE_INFINITY
  }

  return runs
}

/** The top-level list numbers of a piece, in order. */
function numbersOf(lines: readonly string[]): number[] {
  return lines.flatMap(line => TOP_NUMBER.exec(splitLine(line).prefix)?.[1] ?? []).map(Number)
}

function isConsecutive(numbers: readonly number[]): boolean {
  return numbers.every((number, at) => at === 0 || number === (numbers[at - 1] ?? 0) + 1)
}

/** Whether a piece holds only Markdown known to be drawn in full, whatever stands around it. */
function isKnown(lines: readonly string[]): boolean {
  if (lines.length === 1 && RULE.test(lines[0] ?? '')) return true

  if (isTableKnown(lines)) return true

  return lines.length > 0 && lines.every(isLineKnown) && isConsecutive(numbersOf(lines)) && inlineRuns(lines).every(isInlineKnown)
}

/** A piece of text as a block of its own. Indented text is prose only where it continues a list, as it is code elsewhere. */
function pieceBlock(pieceLines: readonly string[], open: OpenBlock | undefined): OpenBlock {
  const lines = pieceLines.map(shown).filter(line => !isBlank(line))
  const numbers = numbersOf(lines)
  const isLoose = INDENTED.test(lines[0] ?? '') && !(open?.kind === 'prose' && open.hasList)

  return {
    kind: !isLoose && isKnown(lines) ? 'prose' : 'source',
    text: pieceLines.join(''),
    info: '',
    firstNumber: numbers[0] ?? null,
    lastNumber: numbers.at(-1) ?? null,
    hasList: lines.some(line => ITEM_MARK.test(splitLine(line).prefix)),
    endsInRow: TABLE_LINE.test(shown(pieceLines.at(-1) ?? '')),
  }
}

/** Whether a block can be drawn as one with the open block above it. In prose, a list number must follow the one before it, or it would be renumbered, and nothing may touch a table's last row, or it would be read as a row. */
function isContinuation(open: OpenBlock, block: OpenBlock): boolean {
  const isNextNumber = open.lastNumber === null || block.firstNumber === null || block.firstNumber === open.lastNumber + 1

  return open.kind === block.kind && (block.kind === 'source' || (block.kind === 'prose' && isNextNumber && !open.endsInRow))
}

function joined(open: OpenBlock, block: OpenBlock): OpenBlock {
  return { ...block, text: open.text + block.text, lastNumber: block.lastNumber ?? open.lastNumber, hasList: open.hasList || block.hasList }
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

/** A link followed by its target as code, kept apart from a code span right after it. */
function withTarget(link: string, _label: string, target: string, at: number, whole: string): string {
  return `${link} \`⟨${target}⟩\`${whole.charAt(at + link.length) === MASK ? ' ' : ''}`
}

/** A prose block as the Markdown to draw: every link followed by its target, and the box of a task as code, since a renderer may leave both out. */
function withTargets(text: string): string {
  const spans = text.match(CODE_SPAN) ?? []
  const masked = text.replace(CODE_SPAN, MASK).replace(LINK, withTarget).replace(TASK_MARK, '$1`$2`')
  let next = 0

  return masked.replace(MASKS, () => spans[next++] ?? '')
}

function drawnBlock({ Box, Text, Markdown, Code }: Elements, { kind, text, info }: ExactBlock) {
  const drawn = revealed(text).trimEnd().replace(BLANK_START, '')

  switch (kind) {
    case 'prose':
      return <Markdown text={withTargets(drawn)} />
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

/** A text the person approves as it is stored, drawn so that nothing in it is hidden: link targets are written out, characters that are not seen are named, and Markdown not known to be drawn in full is shown as its source. */
export function exactText(elements: Elements, text: string) {
  const { Box, Text } = elements

  if (revealed(text).trim() === '') return <Text dimColor>This text is blank.</Text>

  return (
    <Box flexDirection="column" rowGap={1}>
      {exactBlocks(text).map(block => drawnBlock(elements, block))}
    </Box>
  )
}
