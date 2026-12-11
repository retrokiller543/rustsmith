/** The options a program takes before its verb: those that take a value (as the next word, `--name=value` or `-Xvalue`) and those that stand alone. */
export type OptionSpec = { values: ReadonlySet<string>; switches: ReadonlySet<string> }

/** An option read before a verb: its name, its value (null for a switch) and how many words it spans. */
export type ReadOption = { name: string; value: string | null; width: 1 | 2 }

export const NO_SWITCHES: ReadonlySet<string> = new Set<string>()

const LONG_WITH_VALUE = /^(--[^=]+)=(.*)$/s
const SHORT_WITH_VALUE = /^(-[^-])(.+)$/s

/** The options before a program's verb, as far as the spec knows them, and the index of the word after them. */
export function readOptions(spec: OptionSpec, args: readonly string[]): { options: ReadOption[]; verb: number } {
  const options: ReadOption[] = []
  let verb = 0
  let option = readOption(spec, args[0], args[1])

  while (option !== null) {
    options.push(option)
    verb += option.width
    option = readOption(spec, args[verb], args[verb + 1])
  }

  return { options, verb }
}

/** One option of the spec at a word, or null when the word is no such option or its value is missing. */
export function readOption(spec: OptionSpec, word: string | undefined, next: string | undefined): ReadOption | null {
  const long = LONG_WITH_VALUE.exec(word ?? '')
  const short = SHORT_WITH_VALUE.exec(word ?? '')

  if (word === undefined) return null

  if (spec.switches.has(word)) return { name: word, value: null, width: 1 }

  if (spec.values.has(word)) return next === undefined ? null : { name: word, value: next, width: 2 }

  if (long !== null && spec.values.has(long[1] ?? '')) return { name: long[1] ?? '', value: long[2] ?? '', width: 1 }

  if (short !== null && spec.values.has(short[1] ?? '')) return { name: short[1] ?? '', value: short[2] ?? '', width: 1 }

  return null
}
