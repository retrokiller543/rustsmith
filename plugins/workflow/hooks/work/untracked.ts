import type { EngineInterface } from 'claude-code'

import { capture } from './record-files'
import type { Freshness } from './records'

const CHUNK = 200
const BLOB_FIELD = 2

/** The names of the untracked files `pathspec` leaves in a worktree, read NUL-separated so a name with spaces, quotes or a newline is whole; null when git fails. */
async function untrackedNames($: EngineInterface, worktree: string, pathspec: readonly string[]): Promise<string[] | null> {
  const listed = await capture($, ['git', 'ls-files', '--others', '--exclude-standard', '-z', ...pathspec], worktree)

  return listed === null ? null : listed.split('\0').filter(name => name !== '')
}

/** Whether these untracked files have the content the blobs of a tree hold: 'current' when every one does, 'stale' when one differs or the tree has no blob of that name, 'unknown' when git fails. It only reads: nothing is written to the repository. */
async function matchTree($: EngineInterface, worktree: string, tree: string, names: readonly string[]): Promise<Freshness> {
  const [held, hashed] = await Promise.all([
    capture($, ['git', '--literal-pathspecs', 'ls-tree', '-r', '-z', tree, '--', ...names], worktree),
    capture($, ['git', 'hash-object', '--', ...names], worktree),
  ])

  if (held === null || hashed === null) return 'unknown'

  const blobs = new Map(
    held
      .split('\0')
      .filter(entry => entry !== '')
      .map(entry => [entry.slice(entry.indexOf('\t') + 1), entry.slice(0, entry.indexOf('\t')).split(' ')[BLOB_FIELD]] as const),
  )
  const hashes = hashed.trim().split('\n')

  if (hashes.length !== names.length) return 'unknown'

  return names.every((name, at) => blobs.get(name) === hashes[at]) ? 'current' : 'stale'
}

/** How a gate stamped with `tree` stands against the untracked files of its worktree, once its head and fingerprint match: the fingerprint holds only their names, so their content is compared with the blobs of the reviewed tree. 'current' with none; 'stale' for an edited or added file; 'unknown' when git fails. */
export async function untrackedFreshness($: EngineInterface, worktree: string, tree: string, pathspec: readonly string[]): Promise<Freshness> {
  const names = await untrackedNames($, worktree, pathspec)

  if (names === null) return 'unknown'

  for (let at = 0; at < names.length; at += CHUNK) {
    const freshness = await matchTree($, worktree, tree, names.slice(at, at + CHUNK))

    if (freshness !== 'current') return freshness
  }

  return 'current'
}
