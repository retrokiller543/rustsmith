import type { EngineInterface } from 'claude-code'

import { readText } from './cli'
import { loadRemembered } from './decisions'
import { messageOf } from './errors'
import { loadGateDigests } from './gate/digest'
import { sweepGoneBranches } from './inbox/cleanup'
import { syncQuestions } from './inbox/questions'
import { loadConsents } from './items/consent'
import { readItems } from './items/progress'
import { readGone } from './items/gone'
import { loadReadyPlans } from './items/review'
import { findPlan } from './plan'
import { readRecords } from './records'
import type { BoardItem, Checkout } from './state'
import { board, isInside, repaint } from './state'
import { readRequest, watchPaths } from './watch/files'
import { orProblem, StoredProblem } from './watch/version'

/** A worktree as a listing names it, before its local state is read. */
type Listed = { path: string; branch: string | null }

/** A repository's primary worktree and the worktrees of it not yet on the board. */
type Found = { repo: string; copies: Listed[] }

const MAX_CHILDREN = 64

let startDir: string | null = null

const told = new Set<string>()

/** Keeps the session's first directory, which still names its repositories after the session moves into a worktree. */
export function rememberStart(cwd: string) {
  startDir ??= cwd
}

export function parseWorktrees(porcelain: string): Listed[] {
  return porcelain.split(/\n\s*\n/).flatMap(block => {
    const lines = block.split('\n').map(line => line.trim())
    const path = lines.find(line => line.startsWith('worktree '))?.slice('worktree '.length)
    const branch = lines.find(line => line.startsWith('branch '))?.slice('branch '.length).replace(/^refs\/heads\//, '')

    return path === undefined || lines.includes('bare') ? [] : [{ path, branch: branch ?? null }]
  })
}

/** The worktrees of the repository holding `dir`: the engine's answer, else git's own for a repository the engine does not cover. */
async function listRepo($: EngineInterface, dir: string): Promise<Listed[]> {
  const copies = await $.vcs.list({ path: dir }).catch(() => [])

  if (copies.length > 0) return copies.map(copy => ({ path: copy.path, branch: copy.branch ?? null }))

  const porcelain = await readText($, ['git', 'worktree', 'list', '--porcelain'], dir)

  return porcelain === null ? [] : parseWorktrees(porcelain)
}

async function childRepos($: EngineInterface, dir: string): Promise<string[]> {
  const entries = await $.fs.list(dir).catch(() => [])
  const dirs = entries
    .filter(entry => entry.kind === 'dir' && !entry.name.startsWith('.'))
    .map(entry => `${dir}/${entry.name}`)
    .slice(0, MAX_CHILDREN)
  const marked = await Promise.all(dirs.map(async path => ((await $.fs.exists(`${path}/.git`).catch(() => false)) ? path : null)))

  return marked.filter(path => path !== null)
}

/** Each repository's worktrees, primary first; a folder outside every repository contributes the checkouts right below it. */
async function findRepos($: EngineInterface, folders: readonly string[], watched: readonly string[]): Promise<Found[]> {
  const found: Found[] = []
  const seen = new Set<string>()

  async function add(dir: string, mayScan: boolean) {
    const copies = await listRepo($, dir)
    const fresh = copies.filter(copy => !seen.has(copy.path))

    if (copies.length === 0 && mayScan) {
      for (const child of await childRepos($, dir)) await add(child, false)
    }

    fresh.forEach(copy => seen.add(copy.path))

    if (copies[0] !== undefined && fresh.length > 0) found.push({ repo: copies[0].path, copies: fresh })
  }

  for (const folder of folders) await add(folder, true)

  for (const worktree of watched) {
    if (!seen.has(worktree)) await add(worktree, false)
  }

  return found
}

async function readCounts($: EngineInterface, path: string): Promise<{ changed: number; unpushed: number }> {
  const status = await $.vcs.status({ path }).catch(() => null)

  if (status !== null && status.unknown === undefined) return { changed: status.changes.length, unpushed: status.unpublished }

  const porcelain = await readText($, ['git', 'status', '--porcelain'], path)
  const ahead = await readText($, ['git', 'rev-list', '--count', 'HEAD', '--not', '--remotes'], path)

  return { changed: porcelain === null || porcelain === '' ? 0 : porcelain.split('\n').length, unpushed: Number(ahead) || 0 }
}

async function readCheckout($: EngineInterface, listed: Listed, repo: string, cwd: string): Promise<Checkout> {
  const counts = await readCounts($, listed.path)
  const head = await readText($, ['git', 'rev-parse', 'HEAD'], listed.path)

  return {
    path: listed.path,
    repo,
    branch: listed.branch,
    head,
    isCurrent: isInside(cwd, listed.path),
    ...counts,
    plan: await findPlan($, listed.path, listed.branch),
    records: await readRecords($, listed.path, listed.branch, head),
  }
}

/** The worktrees the watch request names; none from a request that cannot be used, which the watcher reports. */
async function watchedWorktrees($: EngineInterface): Promise<string[]> {
  const request = await orProblem(readRequest($, (await watchPaths($)).request))
  const pulls = request === null || request instanceof StoredProblem ? [] : request.pulls

  return pulls.map(target => target.worktree).filter(worktree => worktree !== '')
}

/** Tells the person once per distinct message; the refresh goes on without what failed. */
function noticeQuestionsFailure($: EngineInterface, message: string) {
  if (told.has(message)) return

  told.add(message)
  $.ui.toast(message)
}

/** Removes the questions of gone branches, rebuilds the questions from their files, and tells the person once per distinct message about what failed. */
async function noticeQuestions($: EngineInterface, checkouts: readonly Checkout[]) {
  const removals = await sweepGoneBranches($, checkouts)
  const failures = await syncQuestions($, checkouts).catch((error: unknown) => [messageOf(error)])

  for (const message of removals) noticeQuestionsFailure($, message)

  for (const message of failures) noticeQuestionsFailure($, `Questions files could not be loaded: ${message}`)
}

/** A load from the mod's store answering null, or what the person is told when it fails, after `what` and the repository. */
function outcomeOf(load: Promise<void>, what: string, repo: string): Promise<string | null> {
  return load.then(
    () => null,
    (error: unknown) => `${what}: ${repo}: ${messageOf(error)}`,
  )
}

/** Loads each repository's remembered decisions, gate digests, finished drafts and open questions about work, and tells the person once per distinct message about a store that could not be read. */
async function noticeStored($: EngineInterface, repos: readonly string[]) {
  const remembered = repos.map(repo => outcomeOf(loadRemembered($, repo), 'Remembered decisions could not be loaded', repo))
  const gates = repos.map(repo => outcomeOf(loadGateDigests($, repo), 'Gate records could not be checked', repo))
  const drafts = repos.map(repo => outcomeOf(loadReadyPlans($, repo), 'Plans that wait on your approval could not be loaded', repo))
  const consents = repos.map(repo => outcomeOf(loadConsents($, repo), 'Questions about giving up or taking over work could not be loaded', repo))

  for (const message of await Promise.all([...remembered, ...gates, ...drafts, ...consents])) {
    if (message !== null) noticeQuestionsFailure($, message)
  }
}

/** Reads each repository's work items onto the board, and tells the person once per distinct message about a registry that could not be read. Its items stay as they were last read; while they never were, the repository is left out of `itemsRead`, so that its work is not taken for nobody's. */
async function noticeItems($: EngineInterface, repos: readonly string[]) {
  const read = repos.map(async (repo): Promise<{ repo: string; items: BoardItem[] | null; failure: string | null }> => {
    try {
      return { repo, items: await readItems($, repo), failure: null }
    } catch (error) {
      return { repo, items: null, failure: `Work items could not be loaded: ${repo}: ${messageOf(error)}` }
    }
  })
  const loaded = await Promise.all(read)
  const { items: lastItems, itemsRead: lastRead } = board

  board.items = loaded.flatMap(({ repo, items }) => items ?? lastItems.filter(entry => entry.repo === repo))
  board.itemsRead = new Set(loaded.filter(({ repo, items }) => items !== null || lastRead.has(repo)).map(({ repo }) => repo))
  board.itemsFailed = new Set(loaded.filter(({ failure }) => failure !== null).map(({ repo }) => repo))

  for (const { failure } of loaded) {
    if (failure !== null) noticeQuestionsFailure($, failure)
  }
}

export async function refreshLocal($: EngineInterface) {
  const cwd = await $.session.cwd()
  const folders = [...new Set([cwd, startDir ?? cwd])]
  const repos = await findRepos($, folders, await watchedWorktrees($))
  const checkouts = repos.flatMap(({ repo, copies }) => copies.map(copy => readCheckout($, copy, repo, cwd)))
  const repoPaths = [...new Set(repos.map(({ repo }) => repo))]

  board.searched = folders
  board.checkouts = await Promise.all(checkouts)

  await noticeStored($, repoPaths)
  await noticeItems($, repoPaths)
  await readGone($)
  await noticeQuestions($, board.checkouts)
  repaint($)
}
