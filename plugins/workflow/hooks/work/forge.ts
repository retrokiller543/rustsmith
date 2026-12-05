import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { CliError, readText } from './cli'
import type { ForgejoLogin } from './forgejo'
import { findForgejoLogin, readForgejo } from './forgejo'
import { isGitHub, readGitHub } from './github'
import type { Origin } from './origin'
import { parseOrigin } from './origin'
import type { BranchTip, ForgeStatus, PullRequest, ReviewState } from './state'
import { board, repaint } from './state'

/** The forge an origin host resolved to, and how to reach it. */
type Detected = Reachable | { kind: 'unknown' }

/** A forge the sidebar can read, with what reading it needs. */
export type Reachable = { kind: 'github' } | { kind: 'forgejo'; login: ForgejoLogin }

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

async function readFrom(
  $: EngineInterface,
  forge: Reachable,
  origin: Origin,
  tips: readonly BranchTip[],
): Promise<BranchPullRequest[]> {
  if (forge.kind === 'github') return readGitHub($, origin)

  return readForgejo($, origin, forge.login, tips)
}

export async function readOrigin($: EngineInterface, root: string): Promise<Origin | null> {
  const url = await readText($, ['git', 'remote', 'get-url', 'origin'], root)

  return url === null ? null : parseOrigin(url)
}

export async function reachRepo($: EngineInterface, root: string): Promise<{ origin: Origin; forge: Reachable } | null> {
  const origin = await readOrigin($, root)
  const forge = origin === null ? null : await detect($, origin.host)

  return origin === null || forge === null || forge.kind === 'unknown' ? null : { origin, forge }
}

async function readBoard($: EngineInterface, root: string, tips: readonly BranchTip[]): Promise<ForgeStatus> {
  const origin = await readOrigin($, root)
  const forge = origin === null ? null : await detect($, origin.host)
  const branches = tips.map(tip => tip.name)

  if (origin === null || forge === null) return { kind: 'no-origin' }

  if (forge.kind === 'unknown') return { kind: 'unknown-host', host: origin.host }

  try {
    board.pullRequests = pickPerBranch(await readFrom($, forge, origin, tips), branches)
  } catch (error) {
    const message = error instanceof CliError ? error.message : 'read failed'

    return { kind: 'error', forge: forge.kind, message }
  }

  return { kind: 'ok', forge: forge.kind, readAt: Date.now() }
}

async function poll($: EngineInterface) {
  const root = board.checkouts[0]
  const tips = board.checkouts.flatMap(checkout =>
    checkout.branch === null ? [] : [{ name: checkout.branch, head: checkout.head }],
  )

  if (root === undefined) return

  board.forge = await readBoard($, root.path, tips)
  repaint($)
}

export function refreshForge($: EngineInterface): Promise<void> {
  inFlight ??= poll($).finally(() => {
    inFlight = null
  })

  return inFlight
}
