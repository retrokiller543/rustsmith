import { oneLine } from '../one-line'

/** How long one part of a text may be: the engine refuses a drawing of more than 100,000 characters, and the tab draws other items too. */
const PART_LENGTH = 20_000
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u{10EEEE}]/gu
const HIGH_SURROGATE = /[\uD800-\uDBFF]/

/** A text with every character that draws as nothing, or changes how the rest is drawn, spelled out as `⟨U+202E⟩`, and so is U+10EEEE, over which the engine refuses a whole pane; line breaks and tabs stay, and `\r\n` is one line break. */
export function revealed(text: string): string {
  return text.replaceAll('\r\n', '\n').replace(UNSEEN, char => (char === '\n' || char === '\t' ? char : `⟨U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`))
}

/** A label or a one-line text as it is drawn: on one line, with `revealed`. */
export function shownLine(text: string): string {
  return revealed(oneLine(text))
}

/** A text in parts short enough to draw, which joined are the whole text; cut after a line break where there is one. */
export function partsOf(text: string): string[] {
  const parts: string[] = []
  let rest = text

  while (rest.length > PART_LENGTH) {
    const line = rest.lastIndexOf('\n', PART_LENGTH - 1) + 1
    const cut = line > 0 ? line : PART_LENGTH - (HIGH_SURROGATE.test(rest.charAt(PART_LENGTH - 1)) ? 1 : 0)

    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }

  return [...parts, rest]
}
