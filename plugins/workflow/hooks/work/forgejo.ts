import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { runJson } from './cli'
import type { Origin } from './origin'
import type { BranchTip, CiState, PullRequest, ReviewState } from './state'
import type { Check } from './watch/model'

const PAGE = '50'
const DETACHED_REF = 'refs/pull/'

/** A tea login whose instance serves the origin's host. */
export type ForgejoLogin = { name: string; user: string }

/** One entry of `tea logins list -o json`. */
type TeaLogin = { name?: string; url?: string; ssh_host?: string; user?: string }

/** The fields of a Forgejo pull request the sidebar reads. */
export type ForgejoPullRequest = {
  number: number
  state: 'open' | 'closed'
  draft?: boolean
  merged?: boolean
  comments?: number
  html_url?: string
  user?: { login?: string }
  mergeable?: boolean
  head?: { ref?: string; sha?: string }
  base?: { ref?: string; sha?: string }
  updated_at?: string
}

/** A Forgejo combined commit status, with each context's own state in `statuses`. */
export type ForgejoStatus = {
  state?: string
  total_count?: number
  statuses?: { status?: string; context?: string }[] | null
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

function servesHost(login: TeaLogin, host: string): boolean {
  const webHost = login.url === undefined ? null : hostOf(login.url)

  return webHost === host || login.ssh_host?.toLowerCase() === host
}

export function reviewState(raw: ForgejoPullRequest): ReviewState {
  if (raw.state === 'open') return raw.draft === true ? 'draft' : 'open'

  return raw.merged === true ? 'merged' : 'closed'
}

/** Maps one Forgejo status value (`pending`, `success`, `error`, `failure`, `warning`) to a CI state. */
export function ciOfState(state: string | undefined): CiState {
  if (state === 'pending') return 'running'

  return state === 'error' || state === 'failure' ? 'failed' : 'passed'
}

export function ciFromStatus(status: ForgejoStatus): CiState | null {
  if ((status.total_count ?? 0) === 0) return null

  return ciOfState(status.state)
}

/** Each context of a combined status with its state; an entry that names no context or no state is left out. */
export function checksFromStatus(status: ForgejoStatus): Check[] {
  const checks: Check[] = []

  for (const entry of status.statuses ?? []) {
    if (entry.context === undefined || entry.status === undefined) continue

    checks.push({ name: entry.context, state: ciOfState(entry.status) })
  }

  return checks
}

export function api(login: ForgejoLogin, endpoint: string) {
  return ['tea', 'api', '--login', login.name, endpoint] as const
}

export async function findForgejoLogin($: EngineInterface, host: string): Promise<ForgejoLogin | null> {
  let logins: TeaLogin[]

  try {
    logins = await runJson<TeaLogin[]>($, ['tea', 'logins', 'list', '--output', 'json'])
  } catch {
    return null
  }

  const login = logins.find(one => servesHost(one, host))

  if (login?.name === undefined || login.user === undefined) return null

  return { name: login.name, user: login.user }
}

async function readPage(
  $: EngineInterface,
  origin: Origin,
  login: ForgejoLogin,
  state: ForgejoPullRequest['state'],
): Promise<ForgejoPullRequest[]> {
  const endpoint = `repos/${origin.owner}/${origin.repo}/pulls?state=${state}&sort=recentupdate&limit=${PAGE}`

  return runJson<ForgejoPullRequest[]>($, api(login, endpoint))
}

/** Reads the combined status of a commit; a failed call throws. */
export async function readStatus($: EngineInterface, origin: Origin, login: ForgejoLogin, commit: string) {
  const endpoint = `repos/${origin.owner}/${origin.repo}/commits/${commit}/status`

  return runJson<ForgejoStatus>($, api(login, endpoint))
}

/** The CI state of a commit for the sidebar's list; `'unread'` when the call fails, since no CI is null. */
export async function readCi($: EngineInterface, origin: Origin, login: ForgejoLogin, commit: string): Promise<CiState | 'unread' | null> {
  try {
    return ciFromStatus(await readStatus($, origin, login, commit))
  } catch {
    return 'unread'
  }
}

function toPullRequest(raw: ForgejoPullRequest): Omit<PullRequest, 'ci'> {
  return {
    number: raw.number,
    state: reviewState(raw),
    comments: raw.comments ?? 0,
    commit: raw.head?.sha ?? '',
    url: raw.html_url ?? '',
  }
}

export function branchOf(raw: ForgejoPullRequest, tips: readonly BranchTip[]): string | null {
  const ref = raw.head?.ref

  if (ref === undefined) return null

  if (!ref.startsWith(DETACHED_REF)) return tips.some(tip => tip.name === ref) ? ref : null

  return tips.find(tip => tip.head !== null && tip.head === raw.head?.sha)?.name ?? null
}

export async function readForgejo(
  $: EngineInterface,
  origin: Origin,
  login: ForgejoLogin,
  tips: readonly BranchTip[],
): Promise<BranchPullRequest[]> {
  const mine = (raw: ForgejoPullRequest) => raw.user?.login === login.user && branchOf(raw, tips) !== null
  const open = (await readPage($, origin, login, 'open')).filter(mine)
  const covered = new Set(open.map(raw => branchOf(raw, tips)))
  let closed: ForgejoPullRequest[] = []

  if (tips.some(tip => !covered.has(tip.name))) {
    closed = (await readPage($, origin, login, 'closed')).filter(mine)
  }

  const raws = [...open, ...closed]
  const ci = await Promise.all(
    raws.map(raw => (raw.head?.sha === undefined ? null : readCi($, origin, login, raw.head.sha))),
  )

  return raws.map((raw, index) => ({
    branch: branchOf(raw, tips) ?? '',
    pullRequest: { ...toPullRequest(raw), ci: ci[index] ?? null },
  }))
}
