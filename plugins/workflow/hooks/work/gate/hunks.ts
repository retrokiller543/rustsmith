/** One changed region of a file as `git diff -U0` reports it: the lines it covered before and after, and the file's path before. */
export type Hunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; oldPath: string }

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
const OCTAL = /^[0-7]{3}$/
const SIMPLE_ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }

/** A path as git prints it: plain, or in double quotes with C escapes and octal bytes. A trailing tab, which git adds after a path with a space, is dropped. */
function unquote(raw: string): string {
  const path = raw.replace(/\t$/, '')
  const bytes: number[] = []
  const body = Array.from(path.slice(1, -1))
  const encoder = new TextEncoder()

  if (!path.startsWith('"') || !path.endsWith('"') || path.length < 2) return path

  for (let at = 0; at < body.length; at += 1) {
    const char = body[at] ?? ''
    const next = body[at + 1] ?? ''
    const octal = body.slice(at + 1, at + 4).join('')

    if (char !== '\\') {
      bytes.push(...encoder.encode(char))
    } else if (OCTAL.test(octal)) {
      bytes.push(Number.parseInt(octal, 8))
      at += 3
    } else {
      bytes.push(SIMPLE_ESCAPES[next] ?? next.codePointAt(0) ?? 0)
      at += 1
    }
  }

  return new TextDecoder().decode(Uint8Array.from(bytes))
}

/** A path from a `--- a/x` or `+++ b/x` line: without its one-letter directory, or null for /dev/null. */
function sidePath(raw: string): string | null {
  const path = unquote(raw)

  return path === '/dev/null' ? null : path.replace(/^[a-z]\//, '')
}

/** The path a line names after a prefix such as `rename to `, or null when the line starts otherwise. */
function after(line: string, prefix: string): string | null {
  return line.startsWith(prefix) ? unquote(line.slice(prefix.length)) : null
}

/**
 * The hunks of a `git diff -U0` by each file's path after the change, in order: renamed files under their new path (a rename with no content change gets an empty hunk), added files with a hunk from nothing, deleted files under the old path. Paths git quotes are read back; binary files give no hunks.
 */
export function parseHunks(diff: string): Map<string, Hunk[]> {
  const found = new Map<string, Hunk[]>()
  let oldPath: string | null = null
  let newPath: string | null = null
  let isBody = false

  const keep = (hunk: Hunk | null) => {
    const path = newPath ?? oldPath

    if (path === null) return

    const hunks = found.get(path) ?? []

    if (hunk !== null) hunks.push(hunk)

    found.set(path, hunks)
  }

  for (const line of diff.split('\n')) {
    const hunk = isBody ? HEADER.exec(line) : null

    if (line.startsWith('diff --git ')) {
      oldPath = null
      newPath = null
      isBody = false
    } else if (hunk !== null) {
      keep({
        oldStart: Number(hunk[1]),
        oldLines: hunk[2] === undefined ? 1 : Number(hunk[2]),
        newStart: Number(hunk[3]),
        newLines: hunk[4] === undefined ? 1 : Number(hunk[4]),
        oldPath: oldPath ?? newPath ?? '',
      })
    } else if (!isBody) {
      const from = after(line, 'rename from ')
      const to = after(line, 'rename to ')

      if (from !== null) oldPath = from
      else if (to !== null) {
        newPath = to
        keep({ oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, oldPath: oldPath ?? to })
      } else if (line.startsWith('--- ')) oldPath = sidePath(line.slice(4)) ?? oldPath
      else if (line.startsWith('+++ ')) {
        newPath = sidePath(line.slice(4)) ?? newPath
        isBody = true
      }
    }
  }

  return found
}

/** Where a line of the old file stands in the new one, as the range of new lines it covers: an untouched line is one shifted line (`from` equals `to`), a line inside a replaced region is the region's first to last new line, and a line inside a deleted region is the line where it was cut, for both. */
export function movedTo(hunks: readonly Hunk[], line: number): { from: number; to: number } {
  let shift = 0

  for (const hunk of hunks) {
    const isInsertion = hunk.oldLines === 0
    const isAbove = isInsertion ? line <= hunk.oldStart : line < hunk.oldStart

    if (isAbove) break

    if (!isInsertion && line < hunk.oldStart + hunk.oldLines) {
      return hunk.newLines === 0
        ? { from: hunk.newStart + 1, to: hunk.newStart + 1 }
        : { from: hunk.newStart, to: hunk.newStart + hunk.newLines - 1 }
    }

    shift += hunk.newLines - hunk.oldLines
  }

  return { from: line + shift, to: line + shift }
}

/** The file a row stands in after the renames the hunks show. */
export function fileAfter(row: { file: string | null }, renamed: ReadonlyMap<string, string>): string | null {
  return row.file === null ? null : (renamed.get(row.file) ?? row.file)
}

/** The new path of each file the hunks show renamed, by its old path. */
export function renamesOf(hunks: ReadonlyMap<string, readonly Hunk[]>): Map<string, string> {
  const renamed = new Map<string, string>()

  for (const [path, list] of hunks) {
    const from = list[0]?.oldPath

    if (from !== undefined && from !== path) renamed.set(from, path)
  }

  return renamed
}
