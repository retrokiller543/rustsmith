import type { EngineInterface } from 'claude-code'

import { capture, captureLine } from '../record-files'

/** The file name, inside the worktree's git directory, of the temporary index the reviewed tree is written from. */
export const TREE_INDEX = 'workflow-gate.index'

/**
 * The git tree of the files a gate reviews: the worktree as `git add -A` would stage it, without `.tasks/` (which `git add` refuses to skip by pathspec once `info/exclude` lists it, so it is added and then removed from the temporary index), written from a temporary index so the real index is left alone. Null when git cannot write it.
 */
export async function reviewedTree($: EngineInterface, worktree: string): Promise<string | null> {
  const index = await captureLine($, ['git', 'rev-parse', '--path-format=absolute', '--git-path', TREE_INDEX], worktree)

  if (index === null) return null

  try {
    const env = { GIT_INDEX_FILE: index }
    const read = await capture($, ['git', 'read-tree', '-m', `--index-output=${index}`, 'HEAD'], worktree)
    const added = read === null ? null : await capture($, ['git', 'add', '-A', '--', '.'], worktree, env)
    const left = added === null ? null : await capture($, ['git', 'rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.tasks'], worktree, env)
    return left === null ? null : await captureLine($, ['git', 'write-tree'], worktree, env)
  } finally {
    // Harmless: the next reviewedTree overwrites the file through read-tree --index-output, and it lives in the git directory, outside the worktree.
    await $.fs.remove(index).catch(() => undefined)
  }
}
