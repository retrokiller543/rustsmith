import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Grant, GrantAction, GrantBook, GrantSpan, GrantTarget } from '../../types'
import { pullKey, type Watched } from './model'
import { parseRepo, repoKey } from './origin'
import { checkoutAt } from './resolve'

const USES_KEPT = 50
const WATCH_DIR = 'workflow-watch'
/** The version of the request file this code reads; one without a version is the first. The workflow plugin's `watch/files.ts` holds the same number. */
const REQUEST_VERSION = 1
export const EMPTY_BOOK: GrantBook = { next: 1, grants: [], uses: [] }

export const book = atom({ plugin: 'forge', key: 'book' } as const, EMPTY_BOOK)

/** What a new grant is made of, before it gets an id. */
export type NewGrant = { action: GrantAction; target: GrantTarget; span: GrantSpan; note: string }

export async function readBook($: EngineInterface): Promise<GrantBook> {
  return read($, book)
}

export async function addGrant($: EngineInterface, fresh: NewGrant): Promise<Grant> {
  const now = await $.clock.now()
  const written = await update($, book, current => ({
    ...current,
    next: current.next + 1,
    grants: [...current.grants, { id: `G${current.next}`, grantedAt: now, uses: 0, ...fresh }],
  }))

  return written.grants[written.grants.length - 1] as Grant
}

/** Takes grants away by id, or every grant when `ids` is null; answers how many went. */
export async function revokeGrants($: EngineInterface, ids: readonly string[] | null): Promise<number> {
  let removed = 0

  await update($, book, current => {
    const kept = current.grants.filter(grant => ids !== null && !ids.includes(grant.id))

    removed = current.grants.length - kept.length

    return { ...current, grants: kept }
  })

  return removed
}

/** Logs that a grant let a command through, and drops a grant that was good for one use. */
export async function useGrant($: EngineInterface, grant: Grant, summary: string) {
  const at = await $.clock.now()

  await update($, book, current => ({
    ...current,
    grants: current.grants
      .map(one => (one.id === grant.id ? { ...one, uses: one.uses + 1 } : one))
      .filter(one => one.id !== grant.id || one.span === 'session'),
    uses: [...current.uses, { grantId: grant.id, at, summary }].slice(-USES_KEPT),
  }))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function watchedRepo($: EngineInterface, raw: Record<string, unknown>): Promise<string | null> {
  const named = typeof raw.repo === 'string' && raw.repo !== '' ? parseRepo(raw.repo) : null

  if (named !== null) return repoKey(named)

  return typeof raw.worktree === 'string' && raw.worktree !== '' ? (await checkoutAt($, raw.worktree)).repo : null
}

/** The pull requests the workflow plugin's watcher follows in this session, read from its request file; none when that is of a version this code does not know, which the watcher does not follow either. */
export async function watchedPulls($: EngineInterface): Promise<Watched> {
  const configured = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = await $.env.get('HOME')
  const path = `${configured ?? `${home ?? ''}/.claude`}/${WATCH_DIR}/${await $.session.id()}.json`
  const keys = new Set<string>()
  let raw: unknown

  try {
    raw = JSON.parse(await $.fs.read(path)) as unknown
  } catch {
    return keys
  }

  if (isRecord(raw) && raw.version !== undefined && raw.version !== REQUEST_VERSION) return keys

  const listed = isRecord(raw) && Array.isArray(raw.pulls) ? (raw.pulls as unknown[]) : [raw]

  for (const entry of listed) {
    const repo = isRecord(entry) && Number.isInteger(entry.number) ? await watchedRepo($, entry) : null

    if (repo !== null && isRecord(entry)) keys.add(pullKey(repo, entry.number as number))
  }

  return keys
}
