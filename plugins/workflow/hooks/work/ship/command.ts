import type { Reachable } from '../forge'
import { originName, type Origin } from '../origin'
import type { PrCommand, PullRequestDraft } from './model'

const SESSION_GRANT = /^forge grant (G\d+): open-pr on (?:branch (.+) of )?([^\s,]+), for this session$/
const PULL_REQUEST_URL = /https?:\/\/\S+\/pulls?\/\d+/
const QUOTE_OR_CONTROL = /['\u0000-\u001f\u007f]/

/** Pushes the commit that was checked and approved, not whatever HEAD is by then. `-u` is left out: git sets no upstream when the source is a commit. */
export function pushArgv(branch: string, head: string): string[] {
  return ['git', 'push', '--', 'origin', `${head}:refs/heads/${branch}`]
}

export function upstreamArgv(branch: string): string[] {
  return ['git', 'branch', `--set-upstream-to=origin/${branch}`, branch]
}

export function cliName(forge: Reachable['kind']): 'gh' | 'tea' {
  return forge === 'github' ? 'gh' : 'tea'
}

export function createCommand(forge: Reachable, origin: Origin, pr: PullRequestDraft): PrCommand {
  if (forge.kind === 'github') return githubCreate(origin, pr)

  return forgejoCreate(forge.login.name, origin, pr)
}

function githubCreate(origin: Origin, pr: PullRequestDraft): PrCommand {
  const repo = originName(origin)
  const argv = [
    'gh',
    'pr',
    'create',
    '--repo',
    repo,
    `--base=${pr.base}`,
    `--head=${pr.branch}`,
    `--title=${pr.title}`,
    '--body-file=-',
  ]

  return { argv: pr.isDraft ? [...argv, '--draft'] : argv, stdin: pr.body }
}

function forgejoCreate(login: string, origin: Origin, pr: PullRequestDraft): PrCommand {
  const repo = `${origin.owner}/${origin.repo}`
  const title = `${pr.isDraft ? 'WIP: ' : ''}${pr.title}`
  const argv = [
    'tea',
    'pulls',
    'create',
    '--login',
    login,
    '--repo',
    repo,
    `--base=${pr.base}`,
    `--head=${pr.branch}`,
    `--title=${title}`,
    `--description=${pr.body}`,
  ]

  return { argv, stdin: null }
}

/** The shortened `open_pr` command a forge grant is asked about; it names `--repo` because a repo-wide grant covers only a command that does. */
export function grantQuery(forge: Reachable['kind'], worktree: string, base: string, branch: string, origin: Origin): string | null {
  const repo = forge === 'github' ? originName(origin) : `${origin.owner}/${origin.repo}`
  const values = [worktree, base, branch, repo]
  const create = forge === 'github' ? 'gh pr create' : 'tea pulls create'

  if (values.some(value => QUOTE_OR_CONTROL.test(value))) return null

  return `cd '${worktree}' && ${create} --repo ${repo} --base '${base}' --head '${branch}'`
}

/** The id of a session `open-pr` grant on this branch of this repository or, for the lead only (`agentId` undefined), on the whole repository, read from the reason the base check gave; null for any other. */
export function sessionGrant(reason: string | undefined, branch: string, origin: Origin, agentId?: string): string | null {
  const match = SESSION_GRANT.exec(reason ?? '')
  const repo = originName(origin).toLowerCase()
  const isRepoWide = match?.[2] === undefined

  if (match === null || (isRepoWide ? agentId !== undefined : match[2] !== branch) || match[3]?.toLowerCase() !== repo) return null

  return match[1]
}

export function prUrl(stdout: string): string | null {
  const match = PULL_REQUEST_URL.exec(stdout)

  return match === null ? null : match[0]
}
