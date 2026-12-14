import { shownLine } from './plan-text'

/** The blocks that draw two cells wide, after the wide (`W`) and fullwidth (`F`) ranges of Unicode Standard Annex 11 (East Asian Width) as terminals' `wcwidth` tables keep them, coarsened to whole blocks: Hangul Jamo initials, CJK symbols to Yi, Hangul syllables, CJK compatibility ideographs and forms, fullwidth forms and signs, the emoticon, transport and supplemental symbol blocks, and the CJK extension planes. Emoji drawn as emoji are added by `Emoji_Presentation`. */
const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]|\p{Emoji_Presentation}/u
const ZERO = /^[\p{M}\p{Cf}]$/u

/** How many cells of a terminal a text takes: East Asian wide characters and emoji take two, combining marks and invisible format characters none, every other character one. */
export function cellsOf(text: string): number {
  let cells = 0

  for (const char of text) cells += ZERO.test(char) ? 0 : WIDE.test(char) ? 2 : 1

  return cells
}

/** A text in at most `columns` cells, cut with `…` when it takes more. */
export function fitted(text: string, columns: number): string {
  let kept = ''
  let cells = 0

  if (cellsOf(text) <= columns) return text

  for (const char of text) {
    cells += cellsOf(char)

    if (cells >= columns) break

    kept += char
  }

  return `${kept}…`
}

/** How many cells a text that may wrap, such as a path in a note or a message of the forge, is cut at: far past any pane. */
export const LONG_CELLS = 500

/** A text as one drawn line of at most `columns` cells, and at least one. */
export function fit(text: string, columns: number): string {
  return fitted(shownLine(text), Math.max(1, columns))
}
