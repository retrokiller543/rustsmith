import type { EngineInterface } from 'claude-code'

import { readText } from './cli'
import type { Checkout, PlanProgress } from './state'
import { board, isInside, repaint } from './state'
import { readRequest, watchPaths } from './watch/files'

/** A worktree as a listing names it, before its local state is read. */
type Listed = { path: string; branch: string | null }

/** A repository's primary worktree and the worktrees of it not yet on the board. */
type Found = { repo: string; copies: Listed[] }

const PLANS_DIR = 'docs/plans'
const TASK = /^\s*- \[([ xX])\] \*\*/gm
const MAX_CHILDREN = 64

let startDir: string | null = null

/** Keeps the session's first directory, which still names its repositories after the session moves into a worktree. */
export function rememberStart(cwd: string) {
  startDir ??= cwd
}

function progressOf(slug: string, text: string): PlanProgress {
  const marks = [...text.matchAll(TASK)].map(match => match[1])

  return {
    slug,
    done: marks.filter(mark => mark !== ' ').length,
    total: marks.length,
  }
}

async function findPlan($: EngineInterface, root: string, branch: string | null): Promise<PlanProgress | null> {
  const dir = `${root}/${PLANS_DIR}`
  const marker = `**Branch:** ${branch}`
  const entries = branch === null ? [] : await $.fs.list(dir).catch(() => [])
  const slugs = entries
    .filter(entry => entry.kind === 'dir')
    .map(entry => entry.name)
    .sort()
    .reverse()

  for (const slug of slugs) {
    const text = await $.fs.read(`${dir}/${slug}/plan.md`).catch(() => null)

    if (text !== null && text.includes(marker)) return progressOf(slug, text)
  }

  return null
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

  return {
    path: listed.path,
    repo,
    branch: listed.branch,
    head: await readText($, ['git', 'rev-parse', 'HEAD'], listed.path),
    isCurrent: isInside(cwd, listed.path),
    ...counts,
    plan: await findPlan($, listed.path, listed.branch),
  }
}

async function watchedWorktrees($: EngineInterface): Promise<string[]> {
  const request = await readRequest($, (await watchPaths($)).request)

  return (request?.pulls ?? []).map(target => target.worktree).filter(worktree => worktree !== '')
}

export async function refreshLocal($: EngineInterface) {
  const cwd = await $.session.cwd()
  const folders = [...new Set([cwd, startDir ?? cwd])]
  const repos = await findRepos($, folders, await watchedWorktrees($))
  const checkouts = repos.flatMap(({ repo, copies }) => copies.map(copy => readCheckout($, copy, repo, cwd)))

  board.searched = folders
  board.checkouts = await Promise.all(checkouts)
  repaint($)
}
