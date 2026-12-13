import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { isInside } from '../state'
import { collapsePath } from '../tasks/plan-path'

/** The lines of a file around a finding, `start` being the number of the first; or why there are none. */
export type Excerpt = { kind: 'lines'; start: number; text: string } | { kind: 'none'; reason: string }

/** How many lines are shown on each side of a finding's line. */
const CONTEXT_LINES = 3
/** The most characters an excerpt may have: the engine refuses a drawing of more than 100,000 characters, and a control character is drawn as eight. */
export const MAX_EXCERPT_CHARACTERS = 4000
/** The longest path an excerpt is read for or a card names. */
export const MAX_PATH_CHARACTERS = 500
/** The most a file may weigh to be read for an excerpt, in bytes. */
const MAX_BYTES = 1_000_000
const MISSING_FILE = / failed: ENOENT$/

/** An excerpt that tells why there is none. */
function none(reason: string): Excerpt {
  return { kind: 'none', reason }
}

/** The path of a file the review named, collapsed, when it lies inside the worktree as it is spelled; null for an absolute path or one that leaves the worktree. */
function spelledInside(worktree: string, file: string): string | null {
  const root = collapsePath(worktree)
  const path = collapsePath(`${root}/${file}`)

  return file.startsWith('/') || !isInside(path, root) || path === root ? null : path
}

/** The lines of `text` around `line`, a number from 1. */
function around(text: string, line: number): Excerpt {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const count = text === '' ? 0 : text.endsWith('\n') ? lines.length - 1 : lines.length

  if (line > count) return none(`the file has ${count} lines, so line ${line} is past its end`)

  const start = Math.max(1, line - CONTEXT_LINES)

  return { kind: 'lines', start, text: lines.slice(start - 1, Math.min(count, line + CONTEXT_LINES)).join('\n') }
}

/**
 * The lines around `line` of `file` in the worktree, read when a card opens. The file is
 * refused when its name is absolute or leaves the worktree, or when a link leads its real path
 * out of the worktree's real path; one over 1 MB is not read. Whatever goes wrong is the
 * excerpt's `reason`, shown on the card in place of the code.
 */
export async function excerptOf($: EngineInterface, worktree: string, file: string, line: number | null): Promise<Excerpt> {
  const path = spelledInside(worktree, file)

  if (file.length > MAX_PATH_CHARACTERS) return none(`the path of the finding is over ${MAX_PATH_CHARACTERS} characters`)

  if (path === null) return none(`${file} is not a path inside the worktree`)

  if (line === null || line < 1) return none('the finding names no line')

  try {
    const own = await $.fs.stat(path, { resolve: true })
    const home = await $.fs.stat(worktree, { resolve: true })

    if (own.realPath === undefined || home.realPath === undefined) return none(`${file} could not be resolved`)

    if (!isInside(own.realPath, home.realPath.replace(/\/+$/, ''))) return none(`${file} is a link that leads out of the worktree`)

    if (own.kind !== 'file') return none(`${file} is not a file`)

    if (own.size > MAX_BYTES) return none(`${file} is over 1 MB, which is too large to show`)

    const lines = around(await $.fs.read(own.realPath, { length: MAX_BYTES }), line)

    return lines.kind === 'lines' && lines.text.length > MAX_EXCERPT_CHARACTERS ? none(`the lines around line ${line} of ${file} are too long to show`) : lines
  } catch (error) {
    const reason = MISSING_FILE.test(messageOf(error)) ? `${file} is not in the worktree` : `${file} could not be read: ${messageOf(error)}`

    return none(reason)
  }
}
