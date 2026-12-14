import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { runJson, succeeds } from './cli'
import { originName, type Origin } from './origin'
import type { CiState, ReviewState } from './state'

const PUBLIC_HOST = 'github.com'
const LIMIT = '20'
const FIELDS = 'number,state,isDraft,headRefName,headRefOid,comments,statusCheckRollup,url'
const CHECK_STATE = [
  'if .__typename == "CheckRun"',
  'then (if .status == "COMPLETED" then .conclusion else "PENDING" end)',
  'else .state end',
].join(' ')
export const CHECKS_PROJECTION = `checks: [.statusCheckRollup[]? | ${CHECK_STATE}]`
export const NAMED_CHECKS_PROJECTION = `named: [.statusCheckRollup[]? | {name: (.name // .context), state: (${CHECK_STATE})}]`
const PROJECTION = [
  '[.[] | {number, state, isDraft, url,',
  'branch: .headRefName, commit: .headRefOid, comments: (.comments | length),',
  `${CHECKS_PROJECTION}}]`,
].join(' ')
const FAILING = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
const PENDING = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])

/** One pull request as the `gh pr list` projection prints it. */
export type GitHubPullRequest = {
  number: number
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  isDraft: boolean
  url: string
  branch: string
  commit: string
  comments: number
  checks: (string | null)[]
}

/** The CI state one check's conclusion or status stands for. */
export function ciFromCheck(check: string): CiState {
  const upper = check.toUpperCase()

  if (FAILING.has(upper)) return 'failed'

  return PENDING.has(upper) ? 'running' : 'passed'
}

export function ciFromChecks(checks: readonly (string | null)[]): CiState | null {
  const known = checks.filter(check => check !== null).map(ciFromCheck)

  if (known.length === 0) return null

  if (known.includes('failed')) return 'failed'

  return known.includes('running') ? 'running' : 'passed'
}

export function reviewState(raw: Pick<GitHubPullRequest, 'state' | 'isDraft'>): ReviewState {
  if (raw.state === 'MERGED') return 'merged'

  if (raw.state === 'CLOSED') return 'closed'

  return raw.isDraft ? 'draft' : 'open'
}

export async function isGitHub($: EngineInterface, host: string): Promise<boolean> {
  return host === PUBLIC_HOST || succeeds($, ['gh', 'auth', 'status', '--hostname', host])
}

/** The author's latest pull requests of each named branch, one `gh pr list --head` read per distinct branch, since one list of every branch with its checks times out where there are many. Rejects when any read fails, so a missing answer is never taken for a missing pull request. */
export async function readGitHub($: EngineInterface, origin: Origin, branches: readonly string[]): Promise<BranchPullRequest[]> {
  const repo = originName(origin)
  const lists = await Promise.all(
    [...new Set(branches)].map(branch =>
      runJson<GitHubPullRequest[]>($, [
        'gh', 'pr', 'list', '--repo', repo, '--author', '@me', '--state', 'all', '--head', branch, '--limit', LIMIT, '--json', FIELDS, '--jq', PROJECTION,
      ]),
    ),
  )

  return lists.flat().map(raw => ({
    branch: raw.branch,
    pullRequest: {
      number: raw.number,
      state: reviewState(raw),
      comments: raw.comments,
      commit: raw.commit,
      url: raw.url,
      ci: ciFromChecks(raw.checks),
    },
  }))
}
