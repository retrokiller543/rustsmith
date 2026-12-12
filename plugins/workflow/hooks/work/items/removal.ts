import type { EngineInterface } from 'claude-code'

import { runChecked } from '../cli'
import { messageOf } from '../errors'
import { folded } from '../one-line'
import { branchFolder, capture, DETACHED, recordsRoot } from '../record-files'
import { isBranchName } from '../ship/input'
import { isInside } from '../state'
import { resolved } from '../tasks/target'
import { uncontained } from './contained'
import type { Listed } from './git'
import { foreignReason, worktreesOf } from './git'
import type { MergedBranch, WorkBranch } from './model'

const TIMEOUT_MS = 20_000
const LONG_TIMEOUT_MS = 120_000
const NOT_FOUND_EXIT = 1
const SHORT = 8
const DRAFTS = 'drafts'
/** The folders of `.tasks/` that are no branch's own, though a branch could have their name. */
const SHARED_FOLDERS: readonly string[] = [DRAFTS, DETACHED]
/** Git counts an untracked file as work here whatever the person's configuration says. */
const COUNT_UNTRACKED = ['-c', 'status.showUntrackedFiles=all']

/** A merged branch that may go: the worktree to remove, null when git lists none for it, and the commit its ref must still name, null when the ref is gone. */
export type Removable = { worktree: string | null; head: string | null }

/** Why something stays where it is. */
export type Kept = { reason: string }

/** The commit of a local branch, or null when there is no such branch. Any other failure of git rejects, so a repository git cannot read is not taken for one without the branch. */
async function tipOf($: EngineInterface, repo: string, branch: string): Promise<string | null> {
  const { exitCode, stdout, stderr } = await $.process.run(['git', 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repo, timeoutMs: TIMEOUT_MS })

  if (exitCode === 0 && stdout.trim() !== '') return stdout.trim()

  if (exitCode === NOT_FOUND_EXIT && stderr.trim() === '') return null

  throw new Error(`git could not read the branch ${branch}: ${stderr.trim().split('\n')[0] || `exit ${exitCode}`}`)
}

/** Every worktree of the repository as git lists it now, the main one first; rejects when git cannot say. */
async function listedNow($: EngineInterface, repo: string): Promise<Listed[]> {
  const found = await worktreesOf($, repo)

  if ('reason' in found) throw new Error(found.reason)

  return found.listed
}

/** Why the worktrees that have a branch checked out keep it from going, or null: the main one, and any but the one registered for it. */
function heldElsewhere(listed: readonly Listed[], { name, worktree }: WorkBranch): string | null {
  const main = listed[0]
  const other = listed.find(entry => entry.branch === name && (entry === main || entry.path !== worktree))

  if (other === undefined) return null

  return other === main ? `it is checked out in the main worktree ${other.path}; switch that checkout to another branch` : `it is checked out in ${other.path}, which is not the worktree registered for it`
}

/** Why the worktrees git lists inside another one keep that one in place, or null when there are none. Git deletes them with it, locked or not and whatever they hold, when they are in an ignored folder. */
function nestedReason(listed: readonly Listed[], path: string): string | null {
  const inner = listed.find(entry => entry.path !== path && isInside(entry.path, path))

  return inner === undefined ? null : `another worktree, ${inner.path}, is inside its worktree ${path}; move or remove that one first`
}

/** Why the worktree registered for a branch may not be removed, or null: it has something else checked out, is locked, is not the project's, or holds changes or untracked files. One whose folder is gone holds nothing. */
async function worktreeReason($: EngineInterface, repo: string, branch: string, found: Listed): Promise<string | null> {
  const { path } = found

  if (found.branch !== branch) return `its worktree ${path} has ${found.branch ?? 'no branch'} checked out instead`

  if (found.isLocked) return `its worktree ${path} is locked`

  if (!(await $.fs.exists(path))) return null

  const foreign = await foreignReason($, repo, branch, path)
  const changes = foreign === null ? (await runChecked($, ['git', ...COUNT_UNTRACKED, 'status', '--porcelain'], path)).split('\n').filter(line => line !== '') : []

  if (foreign !== null) return foreign

  return changes.length === 0 ? null : `its worktree ${path} has ${changes.length} uncommitted or untracked file(s), such as ${changes[0]?.slice(3)}`
}

/** Why the commits of a branch keep it, or null: some are in none of the merged pull requests of its item, `all`, or its own one was only found by name and lacks the branch's last commit. A branch that has no commit of its own yet holds those of the branch below, so an old pull request of its name would count as its merge. Only a head that is not the merged one needs a look at them. */
async function commitsReason($: EngineInterface, repo: string, head: string | null, branch: MergedBranch, all: readonly MergedBranch[]): Promise<string | null> {
  if (head === null || head === branch.merged) return null

  const missing = await uncontained($, repo, head, all)

  if (missing.length > 0) return `it has ${missing.length} local commit(s) that are in no merged pull request, such as ${missing[0]?.slice(0, SHORT)}`

  if (!branch.isByName || !(await uncontained($, repo, head, [branch])).includes(head)) return null

  return `#${branch.pull}, a merged pull request of its name, does not have its last commit ${head.slice(0, SHORT)}, so that one may be older work and this branch not merged`
}

/** Whether a merged branch may go, judged from git as it is now and changing nothing here: the only worktree that has it checked out is the registered one, with no other worktree in it and nothing that is not committed, and every local commit is in the merged pull requests of its item, `all`, the branch's own among them. Rejects when git, origin or the file system cannot say. */
export async function removableOf($: EngineInterface, repo: string, branch: MergedBranch, all: readonly MergedBranch[]): Promise<Removable | Kept> {
  const { name, worktree } = branch

  if (!isBranchName(name)) return { reason: 'it is not a plain branch name' }

  const head = await tipOf($, repo, name)
  const listed = await listedNow($, repo)
  const held = heldElsewhere(listed, branch)
  const found = listed.find(entry => entry.path === worktree)

  if (held !== null) return { reason: held }

  if (found === undefined && worktree !== null && (await $.fs.exists(worktree))) return { reason: `its folder ${worktree} is there, but git lists no worktree in it` }

  const inUse = found === undefined ? null : (nestedReason(listed, found.path) ?? (await worktreeReason($, repo, name, found)))
  const reason = inUse ?? (await commitsReason($, repo, head, branch, all))

  return reason === null ? { worktree: found?.path ?? null, head } : { reason }
}

/** Removes a file tree of real folders; a link in it is removed itself and never followed. */
async function removeTree($: EngineInterface, folder: string) {
  for (const { name, kind, isLink } of await $.fs.list(folder)) {
    const path = `${folder}/${name}`

    await (kind === 'dir' && !isLink ? removeTree($, path) : $.fs.remove(path))
  }

  await $.fs.remove(folder)
}

/** Removes one folder below the `.tasks/` of the base checkout; nothing to do when it is not there, and a rejection when a link leads it elsewhere. */
async function removeRecords($: EngineInterface, repo: string, folder: string) {
  const path = `${recordsRoot(repo)}/${folder}`
  const own = (await $.fs.exists(path)) ? await resolved($, path) : null
  const home = await resolved($, repo)

  if (own === null) return

  if (home?.realPath === undefined || own.realPath !== `${recordsRoot(home.realPath)}/${folder}`) throw new Error(`${path} is not the project's own: a link leads it elsewhere`)

  await removeTree($, path)
}

/** Removes the draft of a plan from the base checkout. */
export async function removeDraft($: EngineInterface, repo: string, slug: string) {
  await removeRecords($, repo, `${DRAFTS}/${slug}`)
}

/**
 * Removes what `removableOf` allowed: the worktree, then the local branch, then its records in the base checkout.
 * Git refuses a worktree that got changes since, and deletes the ref only while it still names the commit that was
 * checked, so a commit made in between stays. Neither looks at other worktrees, inside the removed one or with the
 * branch checked out, so they are listed again before each. The branch's settings (its upstream) go last, and a
 * failure there is ignored: they may not be there, and belong to a branch that is gone. Rejects at the first step
 * that fails; a later call goes on from there.
 */
export async function removeBranch($: EngineInterface, repo: string, branch: WorkBranch, { worktree, head }: Removable) {
  const { name } = branch
  const folder = branchFolder(name)

  if (worktree !== null) {
    const nested = nestedReason(await listedNow($, repo), worktree)

    if (nested !== null) throw new Error(nested)

    await runChecked($, ['git', ...COUNT_UNTRACKED, 'worktree', 'remove', '--', worktree], repo, LONG_TIMEOUT_MS)
  }

  if (head !== null) {
    const held = (await listedNow($, repo)).find(entry => entry.branch === name)

    if (held !== undefined) throw new Error(`it is checked out in ${held.path}`)

    await runChecked($, ['git', 'update-ref', '--no-deref', '-d', `refs/heads/${name}`, head], repo)
    await capture($, ['git', 'config', '--local', '--remove-section', `branch.${name}`], repo)
  }

  if (!SHARED_FOLDERS.includes(folded(folder))) await removeRecords($, repo, folder)
}

/** What a failure says, as the reason something stays. */
export function keptFor(error: unknown): Kept {
  return { reason: messageOf(error) }
}
