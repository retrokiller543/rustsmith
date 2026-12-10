import type { EngineInterface } from 'claude-code'

import { runLines } from '../cli'
import { messageOf } from '../errors'
import { branchFolder, DETACHED, recordsRoot } from '../record-files'
import type { Checkout } from '../state'
import { QUESTIONS_FILE } from './store'

/** The checkouts whose records folder this session has already cleaned. */
const swept = new Set<string>()

/** The local branches of a repository, as the folder names their records live under; rejects with git's own message when the list cannot be read. */
async function localBranches($: EngineInterface, cwd: string): Promise<Set<string>> {
  const names = await runLines($, ['git', 'for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads'], cwd)

  return new Set(names.map(branchFolder))
}

/** The folders of a checkout's `.tasks/` that belong to no local branch; none when it has no such folder. */
async function goneFolders($: EngineInterface, checkout: Checkout, live: ReadonlySet<string>): Promise<string[]> {
  const root = recordsRoot(checkout.path)
  const entries = (await $.fs.exists(root)) ? await $.fs.list(root) : []
  const folders = entries.filter(entry => entry.kind === 'dir' && entry.name !== DETACHED).map(entry => entry.name)

  if (folders.length === 0) return []

  const branches = await localBranches($, checkout.path)

  return folders.filter(folder => !branches.has(folder) && !live.has(folder))
}

async function removeQuestions($: EngineInterface, checkout: Checkout, folder: string) {
  const path = `${recordsRoot(checkout.path)}/${folder}/${QUESTIONS_FILE}`

  if (await $.fs.exists(path)) await $.fs.remove(path)
}

async function sweepOne($: EngineInterface, checkout: Checkout, live: ReadonlySet<string>) {
  for (const folder of await goneFolders($, checkout, live)) await removeQuestions($, checkout, folder)
}

/**
 * Removes the `questions.md` of every branch that is gone, once per checkout and session: each folder of the
 * checkout's `.tasks/` that maps to no local branch, is not the branch of any checkout (a branch with no commit yet is not listed) and is not `detached`. Nothing else in `.tasks/` is touched,
 * since the gate and review records belong to the skills. When the branches cannot be listed or a file cannot be
 * removed nothing more is done for that checkout. Answers why, one line per checkout.
 */
export async function sweepGoneBranches($: EngineInterface, checkouts: readonly Checkout[]): Promise<string[]> {
  const fresh = checkouts.filter(checkout => !swept.has(checkout.path))
  const failures: string[] = []
  const live = new Set(checkouts.flatMap(checkout => (checkout.branch === null ? [] : [branchFolder(checkout.branch)])))

  fresh.forEach(checkout => swept.add(checkout.path))

  for (const checkout of fresh) {
    await sweepOne($, checkout, live).catch((error: unknown) => {
      failures.push(`Questions of gone branches were not removed from ${recordsRoot(checkout.path)}: ${messageOf(error)}`)
    })
  }

  return failures
}
