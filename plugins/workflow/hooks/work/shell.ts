/**
 * A Bash command line taken apart: the words of each simple command in order (redirections left out),
 * the target word of each redirection, and the text of each quoted heredoc.
 */
export type ShellWords = { commands: string[][]; targets: string[]; heredocs: string[] }

/**
 * Where a scan of a command line stands: the word and command being read, whether the word being read is
 * a redirection's target, and the heredoc tags whose bodies start at the next newline.
 */
type Scan = { text: string; at: number; word: string | null; words: string[]; isTarget: boolean; tags: string[]; read: ShellWords }

const BLANKS = new Set([' ', '\t'])
const SEPARATORS = new Set([';', '&', '|'])
const REDIRECT = /^(?:&>>|&>|<<<|<>|<&|>&|>>|>\||<|>)/
const DESCRIPTOR = /^\d+$/
const QUOTE_MARKS = new Set(["'", '"', '\\'])
const UNREADABLE = new Set(['$', '`', '(', ')', '*', '?', '[', ']', '{', '}'])
const UNSAFE_IN_DOUBLE = /[$`\\]/
const HEREDOC = /^<<-?[ \t]*(?:'([^'\n]+)'|"([^"\n]+)")/
const ROUGH_BREAKS = /[\s;&|<>()`$]+/
const QUOTING = /['"\\]/g
const PATTERN = /[*?[\]{}]|^~/
const BRACE_LIST = /\{[^{}]*(?:,|\.\.)[^{}]*\}/g
const GLOB_PART = /\[([!^])?([^\]]*)\]|\*|\?|[^*?[]+|\[/g
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g
const CLASS_SPECIAL = /[\\^]/g

/**
 * The simple commands and quoted heredocs of a Bash command line, or null when it holds anything a shell
 * would expand before running it: a substitution, a variable, a subshell, a glob, a brace, a leading `~`,
 * an unquoted heredoc or an unbalanced quote. `;`, `&`, `|` and newlines end a command. A redirection
 * operator is read whole (`>&`, `&>`, `>|` and the like are no separators), an unquoted file descriptor
 * glued before it is dropped, and its target goes to `targets`, not to the command's words, as Bash runs it.
 */
export function shellWords(text: string): ShellWords | null {
  const scan: Scan = { text, at: 0, word: null, words: [], isTarget: false, tags: [], read: { commands: [], targets: [], heredocs: [] } }

  while (scan.at < text.length) {
    if (!step(scan)) return null
  }

  endCommand(scan)

  return scan.tags.length === 0 ? scan.read : null
}

/**
 * The words of a command line a shell would expand as patterns (globs, brace lists, a leading `~`), read
 * roughly for a line `shellWords` cannot take apart: split at blanks and operators, with quotes dropped.
 */
export function patternWords(text: string): string[] {
  return text
    .split(ROUGH_BREAKS)
    .map(word => word.replace(QUOTING, ''))
    .filter(word => PATTERN.test(word))
}

/**
 * Whether a pattern word could expand to a path whose last part is the name. A brace list may expand to
 * anything there, and a pattern that makes no valid expression is taken to match.
 */
export function couldName(pattern: string, name: string): boolean {
  const flat = flattenBraces(pattern)
  const last = flat.slice(flat.lastIndexOf('/') + 1)
  const source = last.replace(GLOB_PART, globPart)

  try {
    return new RegExp(`^${source}$`).test(name)
  } catch {
    return true
  }
}

function flattenBraces(pattern: string): string {
  const flat = pattern.replace(BRACE_LIST, '*')

  return flat === pattern ? flat : flattenBraces(flat)
}

function globPart(part: string, negated: string | undefined, members: string | undefined): string {
  if (members !== undefined) return `[${negated === undefined ? '' : '^'}${members.replace(CLASS_SPECIAL, '\\$&')}]`

  if (part === '*') return '.*'

  if (part === '?') return '.'

  return part.replace(REGEX_SPECIAL, '\\$&')
}

function step(scan: Scan): boolean {
  const char = scan.text[scan.at] ?? ''

  if (char === '\\') return escaped(scan)

  if (char === "'" || char === '"') return quoted(scan, char)

  if (char === '#' && scan.word === null) return comment(scan)

  if (char === '~' && scan.word === null) return false

  if (scan.text.startsWith('<<', scan.at) && !scan.text.startsWith('<<<', scan.at)) return heredoc(scan)

  if (char === '<' || char === '>' || scan.text.startsWith('&>', scan.at)) return redirection(scan)

  if (char === '\n') return newline(scan)

  if (UNREADABLE.has(char)) return false

  if (BLANKS.has(char)) return breakWord(scan, 1)

  if (SEPARATORS.has(char)) return breakCommand(scan)

  scan.word = (scan.word ?? '') + char
  scan.at += 1

  return true
}

function escaped(scan: Scan): boolean {
  const next = scan.text[scan.at + 1]

  if (next === undefined) return false

  if (next !== '\n') scan.word = (scan.word ?? '') + next

  scan.at += 2

  return true
}

function quoted(scan: Scan, mark: string): boolean {
  const end = scan.text.indexOf(mark, scan.at + 1)
  const part = scan.text.slice(scan.at + 1, end)

  if (end < 0 || (mark === '"' && UNSAFE_IN_DOUBLE.test(part))) return false

  scan.word = (scan.word ?? '') + part
  scan.at = end + 1

  return true
}

function comment(scan: Scan): boolean {
  const end = scan.text.indexOf('\n', scan.at)

  scan.at = end < 0 ? scan.text.length : end

  return true
}

function redirection(scan: Scan): boolean {
  const operator = REDIRECT.exec(scan.text.slice(scan.at))?.[0] ?? ''
  const word = scan.word ?? ''
  const start = scan.at - word.length
  const isDescriptor = DESCRIPTOR.test(word) && scan.text.slice(start, scan.at) === word && !QUOTE_MARKS.has(scan.text[start - 1] ?? '')

  if (isDescriptor) scan.word = null

  endWord(scan)
  scan.isTarget = true
  scan.at += Math.max(operator.length, 1)

  return true
}

function heredoc(scan: Scan): boolean {
  const marker = HEREDOC.exec(scan.text.slice(scan.at))

  if (marker === null) return false

  endWord(scan)
  scan.tags.push(marker[1] ?? marker[2] ?? '')
  scan.at += marker[0].length

  return true
}

function newline(scan: Scan): boolean {
  breakCommand(scan)

  for (const tag of scan.tags.splice(0)) {
    const body = readBody(scan, tag)

    if (body === null) return false

    scan.read.heredocs.push(body)
  }

  return true
}

function readBody(scan: Scan, tag: string): string | null {
  const lines = scan.text.slice(scan.at).split('\n')
  const end = lines.findIndex(line => line.replace(/^\t+/, '') === tag)

  if (end < 0) return null

  scan.at += lines.slice(0, end + 1).join('\n').length + 1

  return lines.slice(0, end).join('\n')
}

function breakWord(scan: Scan, width: number): boolean {
  endWord(scan)
  scan.at += width

  return true
}

function breakCommand(scan: Scan): boolean {
  endCommand(scan)
  scan.at += 1

  return true
}

function endWord(scan: Scan) {
  const word = scan.word
  const into = scan.isTarget ? scan.read.targets : scan.words

  scan.word = null

  if (word === null) return

  into.push(word)
  scan.isTarget = false
}

function endCommand(scan: Scan) {
  endWord(scan)

  if (scan.words.length > 0) scan.read.commands.push(scan.words)

  scan.words = []
  scan.isTarget = false
}
