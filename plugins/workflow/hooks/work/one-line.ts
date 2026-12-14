const SPACE_RUN = /[\s\u0085]+/gu
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u
const LINE_ENDS = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/u
const HIDDEN = /(?![\n\t])[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u{2800}]/gu

/** A text without the characters that are not seen or that turn the direction of the text: control, format, zero-width and blank ones; line feeds and tabs stay. */
export function visible(text: string): string {
  return text.replace(HIDDEN, '')
}

/** A text on one line: every run of whitespace, line breaks and the Unicode line and paragraph separators included, made one space, and the ends trimmed. */
export function oneLine(text: string): string {
  return text.replace(SPACE_RUN, ' ').trim()
}

/** A text with its first character in upper case. */
export function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Whether a text breaks a line anywhere. */
export function hasLineBreak(text: string): boolean {
  return LINE_BREAK.test(text)
}

/** The lines of a text, whatever breaks them. */
export function linesOf(text: string): string[] {
  return text.split(LINE_ENDS)
}

/** A text to stand after a mark two columns wide, such as the bullet of a list: its lines after the first are indented by two, so that they stay under it, and empty ones stay empty. */
export function hanging(text: string): string {
  return linesOf(text)
    .map((line, index) => (index === 0 || line === '' ? line : `  ${line}`))
    .join('\n')
}

/** A name as it is compared without regard to case, as a file system that ignores case compares two names. */
export function folded(name: string): string {
  return name.normalize('NFC').toUpperCase().toLowerCase()
}

const BOLD = /\*\*(?=\S)(.+?)(?<=\S)\*\*/gu
const EMPHASIS = /(?<![\p{L}\p{N}_*])([*_])(?=[\p{L}\p{N}])(.+?)(?<=[\p{L}\p{N}])\1(?![\p{L}\p{N}_*])/gu
const CODE_SPAN = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/gu

/** A text with its inline Markdown markers removed for drawing: bold, emphasis around a word and code spans keep their text; `snake_case` and `a*b` stay as they are. */
export function plain(text: string): string {
  return text.replace(CODE_SPAN, '$2').replace(BOLD, '$1').replace(EMPHASIS, '$2')
}
