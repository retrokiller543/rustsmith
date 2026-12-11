import type { EngineInterface } from 'claude-code'

import type { Intent } from './model'
import type { RawIntent, RepoHint } from './intent'
import { parseRepo, repoKey } from './origin'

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

export async function defaultBranch($: EngineInterface, dir: string): Promise<string | null> {
  const head = await git($, dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')

  return head?.replace(/^origin\//, '') ?? null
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
