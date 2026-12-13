const BARE_KEY = /^[A-Za-z0-9_-]+$/u
const INTEGER = /^-?\d+$/u
const ESCAPES: Record<string, string> = { '\\': '\\', '"': '"', n: '\n', t: '\t', r: '\r' }
const ROOT_TABLE = ''

/** A value of the subset: a string, an integer, a boolean or a list of strings. */
export type TomlScalar = string | number | boolean | string[]

/** A value with the line it was written on. */
export type TomlValue = { line: number; value: TomlScalar }

/** A table with the line of its header, which is 0 for the keys before any header. */
export type TomlTable = { line: number; keys: Map<string, TomlValue> }

/** What the text is: its tables by name, the keys before any header in the one named ''. */
export type Toml = Map<string, TomlTable>

/** Why a text is not in the subset, and the line it is on. */
export type TomlProblem = { line: number; problem: string }

/** A value read from a line: it and where the rest of the line starts. */
type Read = { value: TomlScalar; next: number } | string

/** Whether the parse failed. */
export function isTomlProblem(parsed: Toml | TomlProblem): parsed is TomlProblem {
  return !(parsed instanceof Map)
}

/** The first index at or after `from` that is not a space or a tab. */
function skipBlank(row: string, from: number): number {
  let at = from

  while (row[at] === ' ' || row[at] === '\t') at += 1

  return at
}

/** A quoted string starting at `from`, which holds its opening quote: basic strings read `\\`, `\"`, `\n`, `\t` and `\r`, literal ones read nothing special. */
function readString(row: string, from: number): Read {
  const quote = row[from]
  let value = ''
  let at = from + 1

  if (row.startsWith(quote === '"' ? '"""' : "'''", from)) return 'multi-line strings are not supported'

  while (at < row.length) {
    const char = row[at] ?? ''

    if (char === quote) return { value, next: at + 1 }

    if (char === '\\' && quote === '"') {
      const escaped = ESCAPES[row[at + 1] ?? '']

      if (escaped === undefined) return `unknown escape \\${row[at + 1] ?? ''}`

      value += escaped
      at += 2
    } else {
      value += char
      at += 1
    }
  }

  return 'a string is not closed'
}

/** A list of strings starting at `from`, which holds its `[`, all on one line. */
function readList(row: string, from: number): Read {
  const items: string[] = []
  let at = skipBlank(row, from + 1)

  while (row[at] !== ']') {
    const quote = row[at]

    if (quote !== '"' && quote !== "'") return at >= row.length ? 'a list is not closed' : 'a list holds strings only'

    const item = readString(row, at)

    if (typeof item === 'string') return item

    items.push(item.value as string)
    at = skipBlank(row, item.next)

    if (row[at] === ',') at = skipBlank(row, at + 1)
    else if (row[at] !== ']') return at >= row.length ? 'a list is not closed' : 'expected , or ] in a list'
  }

  return { value: items, next: at + 1 }
}

/** The value that starts at `from`; a string says why it cannot be read. */
function readValue(row: string, from: number): Read {
  const first = row[from]

  if (first === '"' || first === "'") return readString(row, from)

  if (first === '[') return readList(row, from)

  const word = /^[^\s#]*/u.exec(row.slice(from))?.[0] ?? ''

  if (word === 'true' || word === 'false') return { value: word === 'true', next: from + word.length }

  if (INTEGER.test(word)) return { value: Number(word), next: from + word.length }

  return word === '' ? 'a value is missing' : `${word} is not a string, an integer, a boolean or a list of strings`
}

/** A key's name, or why it is not one. */
function keyProblem(key: string): string | null {
  if (BARE_KEY.test(key)) return null

  return key === '' ? 'a key is missing' : `${key} is not a plain name; dotted and quoted keys are not supported`
}

/** The table a header line opens, or why it is not allowed. */
function readHeader(row: string): { name: string } | string {
  const close = row.indexOf(']')
  const name = row.slice(1, close).trim()
  const after = row.slice(close + 1).trim()

  if (row.startsWith('[[')) return 'arrays of tables are not supported'

  if (close < 0) return 'a table header is not closed'

  if (after !== '' && !after.startsWith('#')) return 'only a comment may follow a table header'

  return keyProblem(name) ?? { name }
}

/** The key and value of a line, added to a table; a string says what is wrong. */
function readPair(row: string, table: TomlTable, line: number): string | null {
  const equals = row.indexOf('=')
  const key = (equals < 0 ? row : row.slice(0, equals)).trim()
  const problem = keyProblem(key)

  if (equals < 0) return `${key} needs = and a value`

  if (problem !== null) return problem

  if (table.keys.has(key)) return `${key} is written twice`

  const read = readValue(row, skipBlank(row, equals + 1))

  if (typeof read === 'string') return read

  const rest = row.slice(skipBlank(row, read.next))

  if (rest !== '' && !rest.startsWith('#')) return 'only a comment may follow a value'

  table.keys.set(key, { line, value: read.value })

  return null
}

/** Reads text in the subset of TOML the config uses: flat `[table]` headers, `key = value` with strings, lists of strings, integers and booleans, and `#` comments. Everything else is refused with its line, and nothing is half-read. */
export function parseToml(text: string): Toml | TomlProblem {
  const tables: Toml = new Map([[ROOT_TABLE, { line: 0, keys: new Map() }]])
  let table = tables.get(ROOT_TABLE) as TomlTable

  for (const [index, raw] of text.split(/\r?\n/u).entries()) {
    const row = raw.trim()
    const line = index + 1

    if (row === '' || row.startsWith('#')) continue

    if (row.startsWith('[')) {
      const header = readHeader(row)

      if (typeof header === 'string') return { line, problem: header }

      if (tables.has(header.name)) return { line, problem: `[${header.name}] is written twice` }

      table = { line, keys: new Map() }
      tables.set(header.name, table)

      continue
    }

    const problem = readPair(row, table, line)

    if (problem !== null) return { line, problem }
  }

  return tables
}
