import { inlineRuns, ITEM_MARK, TABLE_LINE, type InlineRun } from './exact-lines'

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
const TASK_BOX = /^\[[ xX]\](?=[ \t]|$)/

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
export function isInlineKnown(text: string): boolean {
  const masked = text.replace(CODE_SPAN, MASK)
  const unlinked = masked.replace(LINK, '$1')

  if (ENTITY.test(text) || UNKNOWN.test(masked) || hasUnclearUrl(masked) || hasUnclearLabel(text)) return false

  return !unlinked.includes('](') && !EDGE_UNDERSCORE.test(unlinked)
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
export function withShownMarks(text: string): string {
  const spans = text.match(CODE_SPAN) ?? []
  const runs = inlineRuns(text.replace(CODE_SPAN, MASK).split('\n'))
  let next = 0

  return runs.map(withMarks).join('\n').replace(MASKS, () => withTicks(spans[next++] ?? ''))
}
