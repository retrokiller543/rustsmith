const WIDE = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]|\p{Emoji_Presentation}/u
const ZERO = /^[\p{M}\p{Cf}]$/u

/** How many cells of a terminal a text takes: East Asian wide characters and emoji take two, combining marks and invisible format characters none, every other character one. */
export function cellsOf(text: string): number {
  let cells = 0

  for (const char of text) cells += ZERO.test(char) ? 0 : WIDE.test(char) ? 2 : 1

  return cells
}
