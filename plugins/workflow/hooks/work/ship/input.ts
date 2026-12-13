import { isRecord } from '../record-files'
import type { Criterion, ShipInput } from './model'
import { safeLine } from './model'

export const OPEN_PR_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    worktree: { type: 'string', description: 'Absolute path of the worktree whose branch to open' },
    title: { type: 'string', description: 'Conventional Commits header for the whole change (forge:git)' },
    why: { type: 'string', description: 'What and why: the problem, and the cause or motivation; one line' },
    changes: {
      type: 'array',
      description: 'One line per file or area: `<file or area>` \u2014 what changed',
      items: { type: 'string' },
    },
    criteria: {
      type: 'array',
      description: 'Acceptance criteria from the issue or plan, met or not, and how',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          met: { type: 'boolean' },
          how: { type: 'string' },
        },
        required: ['text', 'met'],
      },
    },
    notes: {
      type: 'array',
      description: 'Follow-ups and out-of-scope notes; the mod adds the deferred gate rows',
      items: { type: 'string' },
    },
    issues: {
      type: 'object',
      description: 'Issues the pull request completes (Closes) and only touches (Refs), as #42 or owner/repo#42',
      properties: {
        closes: { type: 'array', items: { type: 'string' } },
        refs: { type: 'array', items: { type: 'string' } },
      },
    },
    base: { type: 'string', description: 'The branch to merge into (forge:git, Base branch)' },
    draft: { type: 'boolean', description: 'Open it as a draft' },
  },
  required: ['worktree', 'title', 'why', 'changes', 'base'],
}

const TITLE = /^(feat|fix|refactor|perf|test|docs|build|ci|chore|style|revert)(\([^()\s]+\))?!?: \S/
const BASE = /^[A-Za-z0-9][A-Za-z0-9._\/-]*$/
const BAD_BASE_END = /[\/.]$|\.lock$/
const ISSUE = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#[1-9]\d*$/
const TRAILING_SLASHES = /\/+$/
const CONTROL = /[\u0000-\u001f\u007f]/
const CLOSING_REFERENCE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s*(?:(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#\d+|https?:\/\/\S+\/issues\/\d+)/i
const CRITERIA_ERROR = 'criteria entries need text and met.'

export function readShipInput(raw: unknown): ShipInput | string {
  if (!isRecord(raw)) return 'open_pr needs its input as an object.'

  const worktree = typeof raw.worktree === 'string' ? raw.worktree.replace(TRAILING_SLASHES, '') : ''
  const title = text(raw.title)
  const why = text(raw.why)
  const base = text(raw.base)
  const changes = lines(raw.changes)
  const criteria = criteriaOf(raw.criteria)
  const notes = lines(raw.notes)
  const issues: Record<string, unknown> = isRecord(raw.issues) ? raw.issues : {}
  const closes = issueRefs(issues.closes)
  const refs = issueRefs(issues.refs)

  if (worktree === '') return 'open_pr needs worktree.'

  if (!worktree.startsWith('/')) return 'worktree must be an absolute path.'

  if (CONTROL.test(worktree)) return 'worktree must not contain control characters.'

  if (title === '') return 'open_pr needs title.'

  if (why === '') return 'open_pr needs why.'

  if (base === '') return 'open_pr needs base.'

  if (!TITLE.test(title)) return 'title must be a Conventional Commits header, such as feat(scope): summary.'

  if (!isBranchName(base)) return 'base must be a branch name, such as master or feat/20/22-gate.'

  if (changes.length === 0) return 'open_pr needs at least one line in changes.'

  if (typeof criteria === 'string') return criteria

  if (typeof closes === 'string') return closes

  if (typeof refs === 'string') return refs

  const closing = closingIn({ title, why, changes, criteria, notes })

  if (closing !== null) return closing

  return {
    worktree,
    title,
    why,
    changes,
    criteria,
    notes,
    issues: { closes, refs },
    base,
    isDraft: raw.draft === true,
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? safeLine(value) : ''
}

function lines(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(line => line !== '') : []
}

/** Whether a name is a plain branch name that no git command reads as an option: letters, digits, `.`, `_`, `/` and `-`, not starting with `-`. */
export function isBranchName(name: string): boolean {
  return BASE.test(name) && !name.includes('..') && !name.includes('//') && !BAD_BASE_END.test(name)
}

/** A branch or ref as a sentence of the mod may name it: an agent can write any name into a worktree's HEAD, and one with spaces or hidden characters would read as the mod's own words. Null is a detached HEAD. */
export function shownBranch(name: string | null): string {
  if (name === null) return 'a detached HEAD'

  return isBranchName(name) ? name : 'a branch whose name is not a plain one'
}

/** The first closing keyword followed by an issue reference in a text, as written; null for none. Only `issues.closes` may close an issue. */
export function closingReference(text: string): string | null {
  return CLOSING_REFERENCE.exec(text)?.[0] ?? null
}

/** The refusal for the first closing keyword followed by an issue reference in the free text, or null: only `issues.closes` may close an issue. */
function closingIn(fields: { title: string; why: string; changes: string[]; criteria: Criterion[]; notes: string[] }): string | null {
  const texts: [string, string][] = [
    ['title', fields.title],
    ['why', fields.why],
    ...fields.changes.map((change): [string, string] => ['changes', change]),
    ...fields.criteria.flatMap(({ text: body, how }): [string, string][] => [['criteria', body], ['criteria', how]]),
    ...fields.notes.map((note): [string, string] => ['notes', note]),
  ]

  for (const [field, value] of texts) {
    const match = closingReference(value)

    if (match !== null) return `${field} says "${match}", which would close an issue; list issues to close in issues.closes.`
  }

  return null
}

function criteriaOf(value: unknown): Criterion[] | string {
  if (value === undefined) return []

  if (!Array.isArray(value)) return CRITERIA_ERROR

  const criteria: Criterion[] = []
  for (const entry of value) {
    const item: Record<string, unknown> = isRecord(entry) ? entry : {}
    const body = text(item.text)
    const isMet = item.met

    if (body === '' || typeof isMet !== 'boolean') return CRITERIA_ERROR

    criteria.push({ text: body, isMet, how: text(item.how) })
  }

  return criteria
}

/** The issue references of a list, or why one is not a reference; none when there is no list. */
export function issueRefs(value: unknown): string[] | string {
  const entries = Array.isArray(value) ? value : []
  const refs: string[] = []
  for (const entry of entries) {
    const ref = typeof entry === 'string' ? entry.trim() : ''

    if (!ISSUE.test(ref)) return `"${text(entry)}" is not an issue reference such as #42 or owner/repo#42.`

    refs.push(ref)
  }

  return refs
}
