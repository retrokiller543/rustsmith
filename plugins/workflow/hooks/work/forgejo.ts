import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { runJson } from './cli'
import type { Origin } from './origin'
import type { BranchTip, CiState, PullRequest, ReviewState } from './state'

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
  head?: { ref?: string; sha?: string }
  updated_at?: string
}

/** A Forgejo combined commit status. */
type ForgejoStatus = { state?: string; total_count?: number }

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

export function ciFromStatus(status: ForgejoStatus): CiState | null {
  if ((status.total_count ?? 0) === 0) return null

  if (status.state === 'pending') return 'running'

  return status.state === 'error' || status.state === 'failure' ? 'failed' : 'passed'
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

export async function readCi($: EngineInterface, origin: Origin, login: ForgejoLogin, commit: string) {
  const endpoint = `repos/${origin.owner}/${origin.repo}/commits/${commit}/status`

  try {
    return ciFromStatus(await runJson<ForgejoStatus>($, api(login, endpoint)))
  } catch {
    return null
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
