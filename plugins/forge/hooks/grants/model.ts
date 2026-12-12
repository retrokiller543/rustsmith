import type { Grant, GrantAction, GrantTarget } from '../../types'
import type { Subject } from './intent'

/** A forge write a shell command would make, read from the command alone. */
export type Intent = {
  action: GrantAction
  subject: Subject | null
  /** `host/owner/repo`, lowercase. */
  repo: string
  number: number | null
  branch: string | null
  summary: string
}

/** Pull requests the session watches, as `host/owner/repo#N`. */
export type Watched = ReadonlySet<string>

const PROTECTED = /^(main|master|develop|release\/.*)$/i
const TARGETS_BY_ACTION: Record<GrantAction, readonly GrantTarget['kind'][]> = {
  comment: ['watched', 'pull', 'issue'],
  push: ['branch', 'repo'],
  commit: ['branch', 'repo'],
  'open-pr': ['branch', 'repo'],
  'create-issue': ['repo'],
}

export function isProtectedBranch(branch: string, defaultBranch: string | null): boolean {
  return PROTECTED.test(branch) || branch.toLowerCase() === defaultBranch?.toLowerCase()
}

export function pullKey(repo: string, number: number): string {
  return `${repo.toLowerCase()}#${number}`
}

/** Why a grant may not be recorded, or null when it may. */
export function refusal(action: GrantAction, target: GrantTarget): string | null {
  if (!TARGETS_BY_ACTION[action].includes(target.kind)) {
    return `${action} grants apply to ${TARGETS_BY_ACTION[action].join(' or ')} targets, not ${target.kind}`
  }

  if (target.kind === 'branch' && isProtectedBranch(target.branch, null)) {
    return `${target.branch} is a protected branch; ${action} grants on it are never given`
  }

  return null
}

function isOn(intent: Intent, kind: 'pull' | 'issue'): boolean {
  return intent.subject === kind || intent.subject === 'any'
}

function targetMatches(target: GrantTarget, intent: Intent, watched: Watched): boolean {
  const repo = intent.repo

  switch (target.kind) {
    case 'watched':
      return isOn(intent, 'pull') && intent.number !== null && watched.has(pullKey(repo, intent.number))
    case 'pull':
    case 'issue':
      return isOn(intent, target.kind) && target.repo === repo && target.number === intent.number
    case 'branch':
      return target.repo === repo && target.branch === intent.branch
    case 'repo':
      return target.repo === repo
  }
}

/** The oldest grant that covers the intent, one on a narrower target before any on a whole repository; null when none does. */
export function findGrant(grants: readonly Grant[], intent: Intent, watched: Watched): Grant | null {
  const covering = grants.filter(grant => grant.action === intent.action && targetMatches(grant.target, intent, watched))

  return covering.find(grant => grant.target.kind !== 'repo') ?? covering[0] ?? null
}

export function describeTarget(target: GrantTarget): string {
  switch (target.kind) {
    case 'watched':
      return 'every pull request this session watches'
    case 'pull':
      return `pull request ${target.repo}#${target.number}`
    case 'issue':
      return `issue ${target.repo}#${target.number}`
    case 'branch':
      return `branch ${target.branch} of ${target.repo}`
    case 'repo':
      return target.repo
  }
}

export function describeGrant(grant: Pick<Grant, 'action' | 'target' | 'span'>): string {
  const span = grant.span === 'once' ? 'once' : 'for this session'

  return `${grant.action} on ${describeTarget(grant.target)}, ${span}`
}
