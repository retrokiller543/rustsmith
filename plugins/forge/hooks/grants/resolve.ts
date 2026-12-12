import type { EngineInterface } from 'claude-code'

import type { Intent } from './model'
import type { RawIntent, RepoHint } from './intent'
import { parseRepo, repoKey } from './origin'

const ORIGIN_REFS = 'refs/remotes/origin/'
const TIMEOUT_MS = 10_000
const DEFAULT_HOST = 'github.com'

/** The checkout a command runs in: its directory, origin repository and current branch. */
export type Checkout = { dir: string; repo: string | null; branch: string | null }

export async function git($: EngineInterface, dir: string, ...args: string[]): Promise<string | null> {
  try {
    const { exitCode, stdout } = await $.process.run(['git', '-C', dir, ...args], { timeoutMs: TIMEOUT_MS })

    return exitCode === 0 && stdout.trim() !== '' ? stdout.trim() : null
  } catch {
    return null
  }
}

export function joinDir(base: string, path: string): string {
  if (path.startsWith('/')) return path

  return `${base.replace(/\/+$/, '')}/${path}`
}

async function remoteRepo($: EngineInterface, dir: string, remote: string): Promise<string | null> {
  const url = await git($, dir, 'remote', 'get-url', remote)
  const origin = url === null ? null : parseRepo(url)

  return origin === null ? null : repoKey(origin)
}

async function commonDir($: EngineInterface, dir: string): Promise<string | null> {
  return git($, dir, 'rev-parse', '--path-format=absolute', '--git-common-dir')
}

/** Whether two directories belong to the same repository, worktrees of one included. */
export async function isSameRepository($: EngineInterface, dir: string, other: string): Promise<boolean> {
  const here = await commonDir($, dir)

  return here !== null && here === (await commonDir($, other))
}

export async function checkoutAt($: EngineInterface, dir: string): Promise<Checkout> {
  const branch = await git($, dir, 'rev-parse', '--abbrev-ref', 'HEAD')

  return { dir, repo: await remoteRepo($, dir, 'origin'), branch: branch === 'HEAD' ? null : branch }
}

/** Whether `name` is a plain branch name that exists locally: not spelled as a ref, a remote branch, a tag or `owner:branch`. */
export async function isLocalBranch($: EngineInterface, dir: string, name: string): Promise<boolean> {
  if (/^(refs|heads|tags|remotes)\//.test(name) || name.includes(':')) return false

  return (await git($, dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`)) !== null
}

async function isPlainPush($: EngineInterface, dir: string, branch: string, repo: string): Promise<boolean> {
  const keys = [`branch.${branch}.pushRemote`, 'remote.pushDefault', 'remote.origin.push']
  const urls = (await git($, dir, 'remote', 'get-url', '--push', '--all', 'origin'))?.split('\n') ?? []
  const settings = await Promise.all(keys.map(key => git($, dir, 'config', '--get', key)))
  const isOrigin = (url: string) => {
    const parsed = parseRepo(url.trim())

    return parsed !== null && repoKey(parsed) === repo
  }

  return urls.length > 0 && urls.every(isOrigin) && settings.every(setting => setting === null)
}

/** Origin's default branch as this clone knows it; null when it does not. Read from the whole ref, since the short one changes its form once a local branch is named `origin/<default>`. */
export async function defaultBranch($: EngineInterface, dir: string): Promise<string | null> {
  const head = await git($, dir, 'symbolic-ref', `${ORIGIN_REFS}HEAD`)

  return head?.startsWith(ORIGIN_REFS) === true ? head.slice(ORIGIN_REFS.length) : null
}

async function hintedRepo($: EngineInterface, hint: RepoHint, dir: string): Promise<string | null> {
  if (hint.kind === 'remote') return remoteRepo($, dir, hint.name ?? 'origin')

  if (hint.kind === 'gh') {
    const segments = hint.name.split('/').length
    const named = segments === 2 ? `${hint.host ?? DEFAULT_HOST}/${hint.name}` : hint.name
    const origin = parseRepo(named)

    return origin === null ? null : repoKey(origin)
  }

  const here = await remoteRepo($, dir, 'origin')
  const host = here?.split('/')[0]
  const origin = host === undefined || hint.name.split('/').length !== 2 ? null : parseRepo(`${host}/${hint.name}`)

  return origin === null ? null : repoKey(origin)
}

async function pushTarget($: EngineInterface, raw: RawIntent, dir: string): Promise<{ repo: string | null; branch: string } | null> {
  const remote = raw.repo.kind === 'remote' ? raw.repo.name : null
  const current = await git($, dir, 'rev-parse', '--abbrev-ref', 'HEAD')
  const upstream = await git($, dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')
  const slash = upstream?.indexOf('/') ?? -1
  const upstreamRemote = upstream?.slice(0, slash) ?? null
  const isTracked = current !== null && current !== 'HEAD' && upstream?.slice(slash + 1) === current

  if (raw.branch !== null) return { repo: await remoteRepo($, dir, remote ?? 'origin'), branch: raw.branch }

  if (!isTracked || current === null || upstreamRemote === null || (remote !== null && remote !== upstreamRemote)) return null

  return { repo: await remoteRepo($, dir, upstreamRemote), branch: current }
}

/** Fills in the repository and branch a command acts on, from its flags and the checkout it runs in. */
export async function resolveIntent($: EngineInterface, raw: RawIntent, sessionDir: string): Promise<Intent | null> {
  const dir = raw.cwd === null ? sessionDir : joinDir(sessionDir, raw.cwd)
  const base = { action: raw.action, subject: raw.subject, number: raw.number, summary: raw.summary }

  if (raw.action === 'push') {
    const target = await pushTarget($, raw, dir)

    return target === null || target.repo === null ? null : { ...base, repo: target.repo, branch: target.branch }
  }

  const repo = await hintedRepo($, raw.repo, dir)
  const branch = raw.action === 'open-pr' || raw.action === 'commit' ? (raw.branch ?? (await checkoutAt($, dir)).branch) : null

  return repo === null ? null : { ...base, repo, branch }
}

/**
 * Whether a repo-wide grant may cover the intent, which it does only on a plain local working branch of this checkout's own origin:
 * origin's default branch is known, `open-pr` names the repository, `push` names `origin` and the branch and leaves no other push destination.
 */
export async function isRepoGrantable($: EngineInterface, raw: RawIntent, intent: Intent, target: string): Promise<boolean> {
  const { branch } = intent

  if (branch === null || (await defaultBranch($, target)) === null) return false

  if (raw.action === 'open-pr' && raw.repo.kind === 'remote') return false

  if (raw.action === 'push' && (raw.repo.kind !== 'remote' || raw.repo.name !== 'origin' || raw.branch === null)) return false

  if (intent.repo !== (await checkoutAt($, target)).repo || !(await isLocalBranch($, target, branch))) return false

  return raw.action !== 'push' || isPlainPush($, target, branch, intent.repo)
}
