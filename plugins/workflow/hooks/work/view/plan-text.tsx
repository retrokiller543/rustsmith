import { oneLine, plain } from '../one-line'

/** A block that blank lines do not end: what ends it, and whether it stands inside a list item, with which it ends too. */
type OpenBlock = { closes: RegExp; isNested: boolean }

/** A place where no block of a text is open: where its line starts, and whether a `##` heading or another block starts there. */
type Seam = { at: number; kind: 'section' | 'block' }

/** A `##` heading of a text: its words on one line, where its line starts, and the part of the text it is in. */
export type Heading = { title: string; at: number; part: number }

/** A piece of a part that starts at a heading: its text, and the index of the heading, which is null for what stands before the first. */
export type Section = { text: string; heading: number | null }

/** How long one part of a text may be as `revealed` draws it: the engine refuses a drawing of more than 100,000 characters, and the tab draws other items too. */
const PART_LENGTH = 20_000
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u{10EEEE}]/gu
/** A character that is one with the one after it: the first half of a pair, or the first character of a `\r\n`. */
const HALF = /[\uD800-\uDBFF\r]/
const LINES = /(?<=\n)/
const BLANK = /^[ \t\r\n]*$/
const INDENTED = /^[ \t]/
const HEADING = /^#{1,6}(?:\s|$)/
const SECTION = /^##(?:\s|$)/
const CLOSING_MARKS = /\s#+\s*$/
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/
/** A line that opens a fence: what stands before it, which is the marker when it is the first line of a list item, and its backticks or tildes. */
const FENCE = /^(\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)*)(`{3,}(?!`|.*`)|~{3,})/
/** The HTML blocks that go on over blank lines, and what ends each. */
const HTML_BLOCKS: readonly { opens: RegExp; closes: RegExp }[] = [
  { opens: /^ {0,3}<!--/, closes: /-->/ },
  { opens: /^ {0,3}<(?:script|pre|style|textarea)(?:[\s>]|$)/i, closes: /<\/(?:script|pre|style|textarea)>/i },
]

/** A text with every character that draws as nothing, or changes how the rest is drawn, spelled out as `⟨U+202E⟩`, and so is U+10EEEE, over which the engine refuses a whole pane; line breaks and tabs stay, and `\r\n` is one line break. */
export function revealed(text: string): string {
  return text.replaceAll('\r\n', '\n').replace(UNSEEN, char => (char === '\n' || char === '\t' ? char : `⟨U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`))
}

/** A label or a one-line text as it is drawn: on one line, with `revealed`. */
export function shownLine(text: string): string {
  return revealed(oneLine(text))
}

/** The block a line opens that blank lines do not end; null when it opens none, or ends it itself. */
function openedBy(line: string, isInList: boolean): OpenBlock | null {
  const [, lead = '', marks] = FENCE.exec(line) ?? []
  const html = HTML_BLOCKS.find(({ opens }) => opens.test(line))

  if (marks !== undefined) return { closes: new RegExp(`^\\s*${marks.charAt(0)}{${marks.length},}\\s*$`), isNested: lead.trim() !== '' || (lead !== '' && isInList) }

  return html === undefined || html.closes.test(line) ? null : { closes: html.closes, isNested: false }
}

/** Every place of a text where no block is open, so that what stands on either side draws alone as it does together: before a heading, and before a line that is not indented and follows a blank line, a closed fence or a closed HTML block. A list may be parted between two items with a blank line between them. The text is only looked at, never changed. */
function seamsOf(text: string): Seam[] {
  const seams: Seam[] = []
  let at = 0
  let open: OpenBlock | null = null
  let isInList = false
  let isAfterBlock = true

  for (const line of text.split(LINES)) {
    const isBlank = BLANK.test(line)
    const isFlush = !isBlank && !INDENTED.test(line)

    if (open?.isNested === true && isFlush) open = null

    if (open !== null) {
      isAfterBlock = open.closes.test(line)

      if (isAfterBlock) open = null
    } else {
      const isHeading = HEADING.test(line)

      if (isFlush && (isAfterBlock || isHeading)) seams.push({ at, kind: SECTION.test(line) ? 'section' : 'block' })

      open = openedBy(line, isInList)
      isInList = LIST_ITEM.test(line) || (isInList && (!isFlush || !(isAfterBlock || isHeading)))
      isAfterBlock = isBlank
    }

    at += line.length
  }

  return seams
}

/** The farthest a piece that starts at `from` may go: as many characters as `revealed` draws in `length`, that of one part unless told otherwise. */
function reachFrom(text: string, from: number, length = PART_LENGTH): number {
  let end = Math.min(text.length, from + length)

  for (let drawn = revealed(text.slice(from, end)).length; drawn > length; drawn = revealed(text.slice(from, end)).length) {
    end = from + Math.floor(((end - from) * length) / drawn)
  }

  return end
}

/** Where a block longer than a part is cut: after the last line break before `end`, else at `end` without parting a character or a line break. */
function cutInside(text: string, from: number, end: number): number {
  const line = text.lastIndexOf('\n', end - 1) + 1

  return line > from ? line : end - (HALF.test(text.charAt(end - 1)) ? 1 : 0)
}

/** Where the part that starts at `from` ends. A part that starts inside a block that was cut ends with that block, so that its closing fence does not open one for what follows. */
function endOfPart(text: string, seams: readonly Seam[], from: number): number {
  const end = reachFrom(text, from)
  const within = seams.filter(({ at }) => at > from && at <= end)
  const isWhole = from === 0 || seams.some(({ at }) => at === from)

  if (!isWhole && within[0] !== undefined) return within[0].at

  if (end === text.length) return end

  return (within.findLast(({ kind }) => kind === 'section') ?? within.at(-1))?.at ?? cutInside(text, from, end)
}

/** A text in parts short enough to draw, which joined are the whole text: cut before the last `##` heading that fits, else where no block is open, and inside a block only when it alone is longer than a part. */
export function partsOf(text: string): string[] {
  const seams = text.length > 0 ? seamsOf(text) : []
  const parts: string[] = []
  let from = 0

  while (from < text.length) {
    const end = endOfPart(text, seams, from)

    parts.push(text.slice(from, end))
    from = end
  }

  return parts.length === 0 ? [''] : parts
}

/** The start of a text, at most `length` characters of it as `revealed` draws them: it ends where no block is open, and inside a block only when no whole one fits. */
export function startOf(text: string, length: number): string {
  const end = reachFrom(text, 0, length)

  if (end === text.length) return text

  return text.slice(0, seamsOf(text).findLast(({ at }) => at > 0 && at <= end)?.at ?? cutInside(text, 0, end))
}

/** The `##` headings of a text that stand in no fence and no HTML block, in order. */
export function headingsOf(text: string): Heading[] {
  const ends = partsOf(text).reduce<number[]>((sums, part) => [...sums, (sums.at(-1) ?? 0) + part.length], [])

  return seamsOf(text)
    .filter(({ kind }) => kind === 'section')
    .map(({ at }) => {
      const [line = ''] = text.slice(at).split('\n', 1)

      return { title: shownLine(plain(line.slice(2).replace(CLOSING_MARKS, ''))), at, part: ends.findIndex(end => at < end) }
    })
}

/** A part that starts at `start` of its text in sections, each from one of the headings on; joined they are the part. */
export function sectionsOf(part: string, start: number, headings: readonly Heading[]): Section[] {
  const inside = headings.flatMap(({ at }, heading) => (at >= start && at < start + part.length ? [{ heading, from: at - start }] : []))
  const starts = inside[0]?.from === 0 ? inside : [{ heading: null, from: 0 }, ...inside]

  return starts.map(({ heading, from }, index) => ({ heading, text: part.slice(from, starts[index + 1]?.from) }))
}

/** How many lines a text has; the line break it ends with starts none. */
export function lineCount(text: string): number {
  return text.replace(/\n$/, '').split('\n').length
}
