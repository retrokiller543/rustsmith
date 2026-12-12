/** One plain command, as `readCommand` takes it apart: no chains, pipes, substitutions or globs. */
export type PlainCommand = { cwd: string | null; argv: string[]; stdin: string | null }

/** Only spaces and tabs around the delimiter: bash takes any other blank, such as a carriage return, as part of it. */
const HEREDOC = /[ \t]<<(-?)[ \t]*(?:'([A-Za-z_][\w-]*)'|"([A-Za-z_][\w-]*)")[ \t]*$/
const BARE = /^[A-Za-z0-9_@%+=:,./{}#~^-]+$/
const BRACE_EXPANSION = /\{[^}]*(,|\.\.)[^}]*\}/
const UNSAFE_IN_DOUBLE = /[$`\\!]/

/** The words of one line, or null when it holds anything a shell would expand or chain. */
export function words(line: string): string[] | null {
  const out: string[] = []
  let rest = line.trim()

  while (rest !== '') {
    const quote = rest[0]
    let word: string
    let end: number

    if (quote === "'" || quote === '"') {
      end = rest.indexOf(quote, 1)

      if (end < 0) return null

      word = rest.slice(1, end)

      if (quote === '"' && UNSAFE_IN_DOUBLE.test(word)) return null

      end += 1
    } else {
      end = rest.search(/\s|$/)
      word = rest.slice(0, end)

      if (!BARE.test(word) || word.startsWith('#') || BRACE_EXPANSION.test(word)) return null
    }

    if (end < rest.length && !/\s/.test(rest[end] ?? '')) return null

    out.push(word)
    rest = rest.slice(end).trimStart()
  }

  return out
}

/**
 * The command line and the body of its heredoc, read as bash reads them: the body ends at the first line that is
 * exactly the delimiter, after its leading tabs for `<<-`. Null when anything follows that line, since bash would
 * run it, and when no line ends the body.
 */
function splitHeredoc(command: string): { head: string; stdin: string | null } | null {
  const lines = command.replace(/\n+$/, '').split('\n')
  const first = lines[0] ?? ''
  const marker = HEREDOC.exec(first)

  if (lines.length === 1) return marker === null ? { head: first, stdin: null } : null

  if (marker === null) return null

  const [, dash, single, double] = marker
  const rest = lines.slice(1).map(line => (dash === '-' ? line.replace(/^\t+/, '') : line))
  const end = rest.findIndex(line => line === (single ?? double))

  if (end !== rest.length - 1) return null

  return { head: first.slice(0, marker.index), stdin: rest.slice(0, end).join('\n') }
}

/** Reads a Bash tool command that is a single plain invocation, optionally after `cd <dir> &&` and with a quoted heredoc as stdin. */
export function readCommand(command: string): PlainCommand | null {
  const parts = splitHeredoc(command)
  let cwd: string | null = null
  let head: string

  if (parts === null) return null

  head = parts.head
  const cd = /^\s*cd\s+(\S+|'[^']*'|"[^"]*")\s*&&\s*/.exec(head)

  if (cd !== null) {
    const target = words(cd[1] ?? '')

    if (target === null || target.length !== 1 || target[0]?.startsWith('~')) return null

    cwd = target[0] ?? null
    head = head.slice(cd[0].length)
  }

  const argv = words(head)

  return argv === null || argv.length === 0 ? null : { cwd, argv, stdin: parts.stdin }
}
