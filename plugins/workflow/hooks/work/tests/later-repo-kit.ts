import type { ActItem } from '../items/model'
import { itemsKey } from '../items/registry'
import { act, world, type World } from './finish-kit'
import { REQUEST } from './fixtures'

export const OTHER_REPO = '/work/other'
export const OTHER_TREE = `${OTHER_REPO}/worktrees/feat+other`

/** The small work of this session in a second repository, on `branch`, with that repository's world, and what the host needs to list it after the session's own: a pull request the session watches is in its worktree. */
export function laterListed(branch = 'feat/other', pull = 1) {
  const item: ActItem = act({ goal: 'Other repository', branch: { name: branch, tasks: [], worktree: OTHER_TREE, pull: null } })
  const other: World = world({
    heads: { main: 'e'.repeat(40), [branch]: 'f'.repeat(40) },
    trees: [
      { path: OTHER_REPO, branch: 'main' },
      { path: OTHER_TREE, branch },
    ],
    pulls: {},
  })

  return {
    git: world({ others: { [OTHER_REPO]: other } }),
    item,
    files: { [REQUEST]: JSON.stringify({ number: pull, branch, worktree: OTHER_TREE, handledThrough: 0, pending: [] }) },
    extra: { dirs: { [OTHER_REPO]: [], [OTHER_TREE]: [] }, store: { [itemsKey(OTHER_REPO)]: { version: 1 as const, items: [item] } } },
  }
}
