import type { EngineInterface } from 'claude-code'

import { CliError, runChecked } from '../cli'
import { messageOf } from '../errors'
import { branchFolder, capture, captureLine, commonDirOf } from '../record-files'
import { isBranchName } from '../ship/input'
import { safeLine } from '../ship/model'
import { resolved } from '../tasks/target'

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const LIST = ['git', 'worktree', 'list', '--porcelain']
const ENTRY = /^worktree .+\n(bare|HEAD .+\n(branch .+|detached))(\nlocked.*)?(\nprunable.*)?\n?$/
const BARE_FIELD = 'bare'
const BRANCH_FIELD = 'branch refs/heads/'
const WORKTREE_FIELD = 'worktree '
const PRUNABLE_FIELD = 'prunable'
const LOCKED_FIELD = 'locked'
const PLAN_FILE = 'plan.md'
const LONG_TIMEOUT_MS = 120_000

/** Where a branch is checked out: the worktree's path, and whether the mod made it just now. */
export type WorktreeResult = { ok: true; worktree: string; isNew: boolean } | { ok: false; reason: string }

/** What committing a plan did: the commit it made, or none because the plan was already committed as it is. */
export type PlanCommit = { ok: true; isCommitted: boolean } | { ok: false; reason: string }

/** The folder beside the project that holds its worktrees: `<project>-worktrees`. */
function worktreesDir(repo: string): string {
  const trimmed = repo.replace(/\/+$/, '')
  const cut = trimmed.lastIndexOf('/')

  return `${trimmed.slice(0, cut + 1)}${trimmed.slice(cut + 1)}-worktrees`
}

/** The path where a worktree of a branch of this project is made: the branch with `/` as `+`, in the project's worktree folder. */
export function worktreePath(repo: string, branch: string): string {
  return `${worktreesDir(repo)}/${branchFolder(branch)}`
}

/** One worktree as git lists it: its path, its branch, and whether it is a bare repository or marked prunable or locked. */
type Listed = { path: string; branch: string | null; isBare: boolean; isPrunable: boolean; isLocked: boolean }

/** A refusal as one safe line: paths, names and git's own words come from outside the mod. */
function refused(reason: string): { ok: false; reason: string } {
  return { ok: false, reason: safeLine(reason) }
}

/** Whether a field of a listing is a label alone or the label and a reason after a space. */
function hasLabel(field: string, label: string): boolean {
  return field === label || field.startsWith(`${label} `)
}

/** The worktrees a listing of git names, the main one first: fields end with `end` and entries with two. */
function parseListing(listing: string, end: '\0' | '\n'): Listed[] {
  return listing
    .split(end + end)
    .map(entry => entry.split(end))
    .flatMap(fields => {
      const path = fields.find(field => field.startsWith(WORKTREE_FIELD))
      const branch = fields.find(field => field.startsWith(BRANCH_FIELD))

      if (path === undefined) return []

      return [
        {
          path: path.slice(WORKTREE_FIELD.length),
          branch: branch === undefined ? null : branch.slice(BRANCH_FIELD.length),
          isBare: fields.includes(BARE_FIELD),
          isPrunable: fields.some(field => hasLabel(field, PRUNABLE_FIELD)),
          isLocked: fields.some(field => hasLabel(field, LOCKED_FIELD)),
        },
      ]
    })
}

/** The result of a git command: its output, or the reason it failed with git's first stderr line. */
async function git($: EngineInterface, argv: readonly string[], cwd: string, what: string, timeoutMs?: number): Promise<{ out: string } | { reason: string }> {
  try {
    return { out: await runChecked($, argv, cwd, timeoutMs) }
  } catch (error) {
    return { reason: `${what}: ${error instanceof CliError ? error.reason : messageOf(error)}` }
  }
}

/** The worktrees of the repository a folder is in, the main one first, or why git cannot list them. With `-z` a path with line breaks cannot make a fake entry; git before 2.36 does not know it, and there a listing with an entry of another shape than git writes is refused, since a line break in a path is the likely cause. */
async function worktreesOf($: EngineInterface, folder: string): Promise<{ listed: Listed[] } | { reason: string }> {
  const listing = await git($, [...LIST, '-z'], folder, `git could not list the worktrees of ${folder}`)

  if ('out' in listing) return { listed: parseListing(listing.out, '\0') }

  const plain = await capture($, LIST, folder)

  if (plain === null) return listing

  return plain.split('\n\n').every(entry => entry === '' || ENTRY.test(entry)) ? { listed: parseListing(plain, '\n') } : { reason: `git lists a worktree of ${folder} in a way that cannot be read, likely a path with a line break` }
}

/** The main worktree of the repository a folder is in, which is the base checkout unless the repository is bare; null when git names none. */
export async function mainWorktreeOf($: EngineInterface, folder: string): Promise<{ path: string; isBare: boolean } | null> {
  const found = await worktreesOf($, folder)

  return 'reason' in found ? null : (found.listed[0] ?? null)
}

/** Why a worktree git lists for a branch cannot be used: its folder is gone, which `git worktree prune` clears unless the entry is locked; null when the folder is there. */
async function goneReason($: EngineInterface, repo: string, branch: string, found: Listed): Promise<string | null> {
  if (!found.isPrunable && (await $.fs.exists(found.path))) return null

  const where = `${branch} has a worktree at ${found.path}, but that folder is gone.`

  if (found.isLocked) return `${where} The entry is locked: bring the folder back, or clear it with \`git worktree unlock\` for that path and then \`git worktree prune\`, both in ${repo}.`

  return `${where} Run \`git worktree prune\` in ${repo} to clear the entry, then try again.`
}

/** Why a worktree git lists for a branch is not the project's own checkout of it: its common git directory is another repository's, or its HEAD is not that branch, as when the folder was moved away and a link put in its place; null when it is. */
export async function foreignReason($: EngineInterface, repo: string, branch: string, path: string): Promise<string | null> {
  const mine = await commonDirOf($, repo)
  const theirs = await commonDirOf($, path)
  const head = await captureLine($, ['git', 'symbolic-ref', 'HEAD'], path)

  if (mine === null || theirs !== mine) return `${path} is listed as the worktree of ${branch}, but it is not a worktree of ${repo}: its git directory is ${theirs ?? 'unreadable'}.`

  return head === `refs/heads/${branch}` ? null : `${path} is listed as the worktree of ${branch}, but it has ${head ?? 'no branch'} checked out.`
}

/** Why a worktree cannot be made at a path: the folder for the project's worktrees is not its own beside the project, or the path is taken, as a link too; null when it is free. Failures of the file system are reasons too. */
async function targetReason($: EngineInterface, repo: string, worktree: string): Promise<string | null> {
  const folder = worktreesDir(repo)
  const cut = repo.replace(/\/+$/, '').lastIndexOf('/')

  try {
    if (!(await $.fs.exists(folder))) return null

    const beside = await resolved($, repo.slice(0, cut) || '/')
    const own = await resolved($, folder)

    if (beside?.realPath === undefined || own?.realPath === undefined) return `${folder} could not be resolved.`

    if (own.realPath !== `${beside.realPath.replace(/\/$/, '')}/${folder.slice(cut + 1)}`) return `${folder} is not the project's own worktree folder: a link leads it to ${own.realPath}.`

    const name = worktree.slice(folder.length + 1)

    return (await $.fs.list(folder)).some(entry => entry.name === name) ? `${worktree} already exists; use another branch name or remove it.` : null
  } catch (error) {
    return `${worktree} could not be checked: ${messageOf(error)}`
  }
}

/** Makes the worktree of a branch beside the project, with `/` as `+` in its folder name and no upstream; reuses the worktree where the branch is already checked out, and checks out the branch when it exists without one, or makes it from `base` when it does not. Refuses a branch or base git would read as anything but a plain name, a branch checked out in the main worktree, a worktree whose folder is gone, and a path that is taken. */
export async function addWorktree($: EngineInterface, repo: string, branch: string, base: string): Promise<WorktreeResult> {
  if (!isBranchName(branch)) return refused(`${branch} is not a plain branch name (letters, digits, ., _, / and -, starting with a letter or digit).`)

  if (!isBranchName(base)) return refused(`${base} is not a plain branch name to start ${branch} from.`)

  const listing = await worktreesOf($, repo)

  if ('reason' in listing) return refused(listing.reason)

  const { listed } = listing
  const found = listed.find(entry => entry.branch === branch)

  if (found !== undefined && found === listed[0]) {
    return refused(`${branch} is checked out in the main worktree ${found.path}; switch that checkout to another branch, then try again.`)
  }

  if (found !== undefined) {
    const gone = await goneReason($, repo, branch, found).catch((error: unknown) => `${found.path} could not be checked: ${messageOf(error)}`)

    if (gone !== null) return refused(gone)

    const foreign = await foreignReason($, repo, branch, found.path)

    return foreign === null ? { ok: true, worktree: found.path, isNew: false } : refused(foreign)
  }

  const worktree = worktreePath(repo, branch)
  const taken = await targetReason($, repo, worktree)

  if (taken !== null) return refused(taken)

  const hasBranch = (await capture($, ['git', 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`], repo)) !== null
  const argv = hasBranch
    ? ['git', 'worktree', 'add', '-q', '--', worktree, branch]
    : ['git', 'worktree', 'add', '-q', '--no-track', '-b', branch, '--', worktree, base]

  const added = await git($, argv, repo, `git could not add the worktree ${worktree} for ${branch}`, LONG_TIMEOUT_MS)

  if ('reason' in added) return refused(added.reason)

  return { ok: true, worktree, isNew: true }
}

/** Whether a plan's name is one plain folder name: letters, digits, `.`, `_` and `-`, starting with a letter or digit. */
export function isPlanSlug(slug: string): boolean {
  return SLUG.test(slug) && !slug.includes('..')
}

/** Why a plan cannot be written at `docs/plans/<slug>/plan.md` of a worktree: the deepest folder of that path that exists does not lead where it should under the worktree's own real path, or `plan.md` is a link; null when the write stays inside the worktree. */
async function planRefusal($: EngineInterface, worktree: string, slug: string): Promise<string | null> {
  const home = (await resolved($, worktree))?.realPath
  const folders = ['docs', 'docs/plans', `docs/plans/${slug}`]

  if (home === undefined) return `${worktree} could not be resolved.`

  for (const folder of folders.toReversed()) {
    const found = await resolved($, `${worktree}/${folder}`)

    if (found === null) continue

    if (found.realPath !== `${home.replace(/\/$/, '')}/${folder}`) return `${worktree}/${folder} is not the worktree's own: a link leads it to ${found.realPath ?? 'somewhere that cannot be resolved'}.`

    const isPlanFolder = folder === folders[2]
    const plan = isPlanFolder ? (await $.fs.list(`${worktree}/${folder}`)).find(entry => entry.name === PLAN_FILE) : undefined

    return plan?.isLink === true ? `${worktree}/${folder}/${PLAN_FILE} is a link; a plan is not written through a link.` : null
  }

  return null
}

/** Writes a plan whole through a temporary file beside it, so a reader never sees half of it; null when it is in place, or why it is not. Nothing is followed: a leftover temporary file is removed first, the new one is made only where nothing is, and the folders are checked again before the move. Whatever stops the move, the temporary file is removed once this call may have made it, and left alone when something else made it. */
async function writePlan($: EngineInterface, worktree: string, slug: string, text: string): Promise<string | null> {
  const path = `${worktree}/docs/plans/${slug}/${PLAN_FILE}`
  const temporary = `${path}.tmp`
  let isMine = false

  try {
    const before = await planRefusal($, worktree, slug)

    if (before !== null) return before

    await $.fs.remove(temporary).catch(() => undefined)

    isMine = true

    if (!(await $.fs.write(temporary, text, { ifVersion: 0 })).isSet) {
      isMine = false

      return `${temporary} was made by something else while the plan was written.`
    }

    const after = await planRefusal($, worktree, slug)

    if (after !== null) return after

    await $.fs.rename(temporary, path)

    isMine = false

    return null
  } catch (error) {
    return messageOf(error)
  } finally {
    if (isMine) await $.fs.remove(temporary).catch(() => undefined)
  }
}

/** Commits the plan file of a worktree as it stands, that file alone, whatever else is staged there; no commit when it is already committed as it is. Nothing is written: a tick or an edit made while this runs stays in the file. */
export async function commitPlanFile($: EngineInterface, worktree: string, slug: string): Promise<PlanCommit> {
  const path = `docs/plans/${slug}/plan.md`
  const staged = await git($, ['git', 'add', '--', path], worktree, `git could not stage ${path} in ${worktree}`)

  if ('reason' in staged) return refused(staged.reason)

  const changes = await git($, ['git', 'status', '--porcelain', '--', path], worktree, `git could not read the status of ${path} in ${worktree}`)

  if ('reason' in changes) return refused(changes.reason)

  if (changes.out.trim() === '') return { ok: true, isCommitted: false }

  const message = `docs(plan): add the plan ${slug}`

  const committed = await git($, ['git', 'commit', '--only', '-m', message, '--', path], worktree, `git could not commit ${path} in ${worktree}`, LONG_TIMEOUT_MS)

  if ('reason' in committed) return refused(committed.reason)

  return { ok: true, isCommitted: true }
}

/** Writes the plan to `docs/plans/<slug>/plan.md` of a worktree and commits that file alone, whatever else is staged there; no commit when the plan is already committed as it is. Refuses a slug that is not one plain folder name, and a path that leads out of the worktree through a link. */
export async function commitPlan($: EngineInterface, worktree: string, slug: string, text: string): Promise<PlanCommit> {
  if (!isPlanSlug(slug)) return refused(`${slug} is not a plan name (letters, digits, ., _ and -, starting with a letter or digit).`)

  const failure = await writePlan($, worktree, slug, text)

  if (failure !== null) return refused(`docs/plans/${slug}/plan.md could not be written in ${worktree}: ${failure}`)

  return commitPlanFile($, worktree, slug)
}
