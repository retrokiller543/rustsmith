import type { EngineInterface } from 'claude-code'

import type { BranchPullRequest } from './cli'
import { CliError, runJson, succeeds } from './cli'
import { originName, type Origin } from './origin'
import type { CiState, ReviewState } from './state'

const PUBLIC_HOST = 'github.com'
const LIMIT = 20
const WIDE_LIMIT = 100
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

async function listBranch($: EngineInterface, repo: string, branch: string, limit: number): Promise<GitHubPullRequest[]> {
  const argv = ['gh', 'pr', 'list', '--repo', repo, '--author', '@me', '--state', 'all', '--head', branch, '--limit', String(limit), '--json', FIELDS, '--jq', PROJECTION]

  return runJson<GitHubPullRequest[]>($, argv)
}

/** The author's latest pull requests of one branch. With `--author`, `gh` turns `--head` into a search that matches every branch whose name begins with it, so other branches' pull requests are left out here, and a list that came back full without one of this branch is read again with a wider limit; when that is full too the answer is not known, and it rejects, since none must never be told from a list that was cut off. */
async function readBranch($: EngineInterface, repo: string, branch: string): Promise<GitHubPullRequest[]> {
  const first = await listBranch($, repo, branch, LIMIT)
  const own = first.filter(raw => raw.branch === branch)

  if (own.length > 0 || first.length < LIMIT) return own

  const wide = await listBranch($, repo, branch, WIDE_LIMIT)
  const found = wide.filter(raw => raw.branch === branch)

  if (found.length > 0 || wide.length < WIDE_LIMIT) return found

  throw new CliError('gh pr', `the pull request of ${branch} could not be told apart from those of the branches whose names begin with it`)
}

/** The author's latest pull requests of each named branch, one `gh pr list --head` read per distinct branch, since one list of every branch with its checks times out where there are many. Rejects when any read fails, so a missing answer is never taken for a missing pull request. */
export async function readGitHub($: EngineInterface, origin: Origin, branches: readonly string[]): Promise<BranchPullRequest[]> {
  const repo = originName(origin)
  const lists = await Promise.all([...new Set(branches)].map(branch => readBranch($, repo, branch)))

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
