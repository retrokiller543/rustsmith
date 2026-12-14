import { plain, visible } from '../one-line'
import { safeLine } from '../ship/model'

const NAME_SHOWN = 60
const NAME_KEPT = 200
const DOUBLE_QUOTES = /["\u{201c}-\u{201f}\u{ff02}]/gu
const LINE_BREAKS = /\r\n|[\r\v\f\u{85}\p{Zl}\p{Zp}]/gu
const WEB = /^https?:\/\//i

/** A text cut to a number of characters, the last one an ellipsis when something is missing. */
export function cut(text: string, length: number): string {
  const characters = [...text]

  return characters.length > length ? `${characters.slice(0, length - 1).join('')}…` : text
}

/** Text a stranger or an agent wrote, without characters that are not seen; every kind of line break is kept as a line feed. */
export function cleanText(text: string): string {
  return visible(text.replace(LINE_BREAKS, '\n'))
}

/** The same on one line. */
export function cleanLine(text: string): string {
  return safeLine(cleanText(text))
}

/** A name from the forge as the events file keeps it: clean, and long enough to find what it names. */
export function keptName(name: string): string {
  return cut(cleanLine(name), NAME_KEPT)
}

/** A name from the forge in double quotes for a prompt: short, clean and without a double quote inside, so it cannot read as the mod's own words; empty when nothing of it can be shown. */
export function quoted(name: string): string {
  const shown = cut(plain(cleanLine(name.replace(DOUBLE_QUOTES, ''))), NAME_SHOWN)

  return shown === '' ? '' : `"${shown}"`
}

/** Whether a text starts with `https://` or `http://`. */
export function isWebAddress(text: string): boolean {
  return WEB.test(text)
}

/** A web address, clean; null for anything that does not start with `https://` or `http://`. */
export function webUrl(url: unknown): string | null {
  const address = typeof url === 'string' ? cleanLine(url) : ''

  return isWebAddress(address) ? address : null
}
