import type { GrantAction, GrantSpan, GrantTarget } from '../../types'
import type { NewGrant } from './book'
import { isProtectedBranch, refusal } from './model'
import { parseRepo, repoKey } from './origin'
import type { Checkout } from './resolve'

/** A grant as the tool's input or the command's words spell it, before it is checked. */
export type GrantInput = {
  action?: unknown
  target?: unknown
  number?: unknown
  branch?: unknown
  repo?: unknown
  span?: unknown
  note?: unknown
}

/** A checked grant, or why it cannot be recorded. */
export type SpecResult = { grant: NewGrant } | { error: string }

export const ACTIONS: readonly GrantAction[] = ['comment', 'push', 'commit', 'open-pr', 'create-issue']
export const TARGET_KINDS: readonly GrantTarget['kind'][] = ['watched', 'pull', 'issue', 'branch', 'repo']
const TARGET_ALIASES: Record<string, GrantTarget['kind']> = { pr: 'pull', pulls: 'pull', prs: 'pull' }
const SPANS: readonly GrantSpan[] = ['session', 'once']
export const INPUT_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ACTIONS, description: 'What the grant lets through' },
    target: { type: 'string', enum: TARGET_KINDS, description: 'What it applies to' },
    number: { type: 'integer', description: 'The pull request or issue number, for pull and issue targets' },
    branch: { type: 'string', description: 'For branch targets; the current branch when left out' },
    repo: { type: 'string', description: 'host/owner/repo; the current checkout\'s origin when left out' },
    span: { type: 'string', enum: SPANS, description: 'once, or session (the default)' },
    note: { type: 'string', description: 'The person\'s own words that asked for this grant' },
  },
  required: ['action', 'target', 'note'],
} as const

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null
}

function repoOf(input: GrantInput, here: Checkout): string | null {
  const named = typeof input.repo === 'string' && input.repo !== '' ? parseRepo(input.repo) : null

  return named === null ? here.repo : repoKey(named)
}

function targetOf(kind: GrantTarget['kind'], input: GrantInput, here: Checkout): GrantTarget | string {
  const repo = repoOf(input, here)
  const branch = typeof input.branch === 'string' && input.branch !== '' ? input.branch : here.branch

  if (kind === 'watched') return { kind }

  if (repo === null) return 'no repository: name one as host/owner/repo, or work in a checkout with an origin'

  if (kind === 'repo') return { kind, repo }

  if (kind === 'branch') return branch === null ? 'no branch: name one' : { kind, repo, branch }

  return Number.isInteger(input.number) && (input.number as number) > 0
    ? { kind, repo, number: input.number as number }
    : `a ${kind} target needs its number`
}

/** Checks a grant's fields against the closed sets and the protected branches. */
export function readSpec(input: GrantInput, here: Checkout, defaultBranch: string | null): SpecResult {
  const action = oneOf(input.action, ACTIONS)
  const kindWord = typeof input.target === 'string' ? (TARGET_ALIASES[input.target] ?? input.target) : null
  const kind = oneOf(kindWord, TARGET_KINDS)
  const span = input.span === undefined ? 'session' : oneOf(input.span, SPANS)
  const note = typeof input.note === 'string' ? input.note.trim() : ''

  if (action === null) return { error: `action must be one of ${ACTIONS.join(', ')}` }

  if (kind === null) return { error: `target must be one of ${TARGET_KINDS.join(', ')}` }

  if (span === null) return { error: `span must be one of ${SPANS.join(', ')}` }

  const target = targetOf(kind, input, here)

  if (typeof target === 'string') return { error: target }

  const refused = refusal(action, target)

  if (refused !== null) return { error: refused }

  if (target.kind === 'branch' && isProtectedBranch(target.branch, defaultBranch)) {
    return { error: `${target.branch} is the default branch; ${action} grants on it are never given` }
  }

  return { grant: { action, target, span, note } }
}

/** Reads `<action> <target> [number|branch|repo] [in host/owner/repo] [once]` into tool-shaped input. */
export function wordsToInput(words: readonly string[], note: string): GrantInput {
  const [action, target, ...rest] = words
  const inAt = rest.indexOf('in')
  const named = inAt < 0 ? undefined : rest[inAt + 1]
  const [value] = rest.filter((word, index) => word !== 'once' && (inAt < 0 || (index !== inAt && index !== inAt + 1)))
  const input: GrantInput = { action, target, note, span: rest.includes('once') ? 'once' : undefined, repo: named }

  if (value === undefined) return input

  if (target === 'repo') return { ...input, repo: value }

  return /^\d+$/.test(value) ? { ...input, number: Number(value) } : { ...input, branch: value }
}
