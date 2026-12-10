const SPACE_RUN = /[\s\u0085]+/gu
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u

/** A text on one line: every run of whitespace, line breaks and the Unicode line and paragraph separators included, made one space, and the ends trimmed. */
export function oneLine(text: string): string {
  return text.replace(SPACE_RUN, ' ').trim()
}

/** Whether a text breaks a line anywhere. */
export function hasLineBreak(text: string): boolean {
  return LINE_BREAK.test(text)
}
