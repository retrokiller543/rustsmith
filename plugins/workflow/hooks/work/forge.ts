import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { CliError, readText } from './cli'
import type { ForgejoLogin } from './forgejo'
import { findForgejoLogin, readForgejo } from './forgejo'
import { isGitHub, readGitHub } from './github'
import { syncCounts } from './pane-titles'
import type { Origin } from './origin'
import { parseOrigin } from './origin'
import type { BranchTip, Checkout, ForgeStatus, PullRequest, ReviewState } from './state'
import { board, checkoutsByRepo, repaint } from './state'

/** The forge an origin host resolved to, and how to reach it. */
type Detected = Reachable | { kind: 'unknown' }

/** A forge the sidebar can read, with what reading it needs. */
export type Reachable = { kind: 'github' } | { kind: 'forgejo'; login: ForgejoLogin }

/** One repository's forge read: its status, and its pull requests by branch unless the read failed. */
type RepoRead = { status: ForgeStatus; byBranch: Map<string, PullRequest> | null }

const RANK: Record<ReviewState, number> = { open: 0, draft: 0, merged: 1, closed: 2 }
const detected = new Map<string, Detected>()

let inFlight: Promise<void> | null = null

async function detect($: EngineInterface, host: string): Promise<Detected> {
  const cached = detected.get(host)
  let found: Detected = { kind: 'unknown' }

  if (cached !== undefined) return cached

  if (await isGitHub($, host)) {
    found = { kind: 'github' }
  } else {
    const login = await findForgejoLogin($, host)

    if (login !== null) found = { kind: 'forgejo', login }
  }

  if (found.kind !== 'unknown') detected.set(host, found)

  return found
}

export function pickPerBranch(
  found: readonly BranchPullRequest[],
  branches: readonly string[],
): Map<string, PullRequest> {
  const wanted = new Set(branches)
  const picked = new Map<string, PullRequest>()

  for (const { branch, pullRequest } of found) {
    const current = picked.get(branch)
    const isBetter =
      current === undefined ||
      RANK[pullRequest.state] < RANK[current.state] ||
      (RANK[pullRequest.state] === RANK[current.state] && pullRequest.number > current.number)

    if (wanted.has(branch) && isBetter) picked.set(branch, pullRequest)
  }

  return picked
}

/** The pull requests of the branches named by `tips`, read from the forge: GitHub by name, Forgejo by name and head. Rejects when a read fails. */
export async function readFrom(
  $: EngineInterface,
  forge: Reachable,
  origin: Origin,
  tips: readonly BranchTip[],
): Promise<BranchPullRequest[]> {
  if (forge.kind === 'github') return readGitHub($, origin, tips.map(tip => tip.name))

  return readForgejo($, origin, forge.login, tips)
}

export async function readOrigin($: EngineInterface, root: string): Promise<Origin | null> {
  const url = await readText($, ['git', 'remote', 'get-url', 'origin'], root)

  return url === null ? null : parseOrigin(url)
}

/** The forge serving `host`, or null when neither a gh nor a tea login reaches it. */
export async function reachHost($: EngineInterface, host: string): Promise<Reachable | null> {
  const forge = await detect($, host)

  return forge.kind === 'unknown' ? null : forge
}

async function readRepo($: EngineInterface, repo: string, checkouts: readonly Checkout[]): Promise<RepoRead> {
  const origin = await readOrigin($, repo)
  const forge = origin === null ? null : await detect($, origin.host)
  const tips: BranchTip[] = checkouts.flatMap(checkout =>
    checkout.branch === null ? [] : [{ name: checkout.branch, head: checkout.head }],
  )

  if (origin === null || forge === null) return { status: { kind: 'no-origin' }, byBranch: null }

  if (forge.kind === 'unknown') return { status: { kind: 'unknown-host', host: origin.host }, byBranch: null }

  try {
    const byBranch = pickPerBranch(await readFrom($, forge, origin, tips), tips.map(tip => tip.name))

    return { status: { kind: 'ok', forge: forge.kind, readAt: Date.now() }, byBranch }
  } catch (error) {
    const message = error instanceof CliError ? error.message : 'read failed'

    return { status: { kind: 'error', forge: forge.kind, message }, byBranch: null }
  }
}

async function poll($: EngineInterface) {
  const reads = await Promise.all(
    [...checkoutsByRepo()].map(async ([repo, checkouts]) => ({ repo, checkouts, read: await readRepo($, repo, checkouts) })),
  )
  const pullRequests = new Map<string, PullRequest>()

  for (const { checkouts, read } of reads) {
    for (const checkout of checkouts) {
      const fresh = checkout.branch === null ? undefined : read.byBranch?.get(checkout.branch)
      const pullRequest = read.byBranch === null ? board.pullRequests.get(checkout.path) : fresh

      if (pullRequest !== undefined) pullRequests.set(checkout.path, pullRequest)
    }
  }

  board.forge = new Map(reads.map(({ repo, read }) => [repo, read.status]))
  board.pullRequests = pullRequests
  await syncCounts($)
  repaint($)
}

export function refreshForge($: EngineInterface): Promise<void> {
  inFlight ??= poll($).finally(() => {
    inFlight = null
  })

  return inFlight
}
