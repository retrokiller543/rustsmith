import { CliError } from '../cli'
import { text } from '../inbox/questions'
import { oneLine } from '../one-line'
import { issueRefs } from '../ship/input'
import { safeLine } from '../ship/model'
import { isPlanSlug } from './git'
import { WORK_ACTIONS } from './model'
import { ItemIdError, ItemsUnreadableError } from './registry'

/** What the `work` tool takes. */
export const WORK_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: [...WORK_ACTIONS],
      description:
        "draft: register a plan and get the path to write it to. ready: show the finished draft to the person in Needs you. approve: once they approved it there, make the bottom branch's worktree and commit the plan. branch: make the worktree of a later branch of the approved plan. start: begin small work without a plan on a branch in its own worktree.",
    },
    slug: { type: 'string', description: "The plan's folder name, such as 2026-12-12-csv-export; needed by draft, else this session's newest plan" },
    branch: { type: 'string', description: 'branch: a branch of ## Stacks. start: the new branch' },
    goal: { type: 'string', description: 'start only: what the work is for, in one line' },
    base: { type: 'string', description: "start only: the branch to start from; origin's default branch when left out" },
    issues: { type: 'array', items: { type: 'string' }, description: 'draft and start: the issues it is about, such as #42 or owner/repo#42' },
  },
  required: ['action'],
}

/** A `work` call as read and checked. `slug` is null for the session's newest plan, `base` null for origin's default branch. */
export type WorkInput =
  | { action: 'draft'; slug: string; issues: string[] }
  | { action: 'ready' | 'approve'; slug: string | null }
  | { action: 'branch'; slug: string | null; branch: string }
  | { action: 'start'; goal: string; branch: string; base: string | null; issues: string[] }

/** A `work` call refused, with the reason the agent is given. */
export class WorkRefusal extends Error {}

/** The failures of a `work` call whose message tells the agent what is wrong. */
const REFUSALS = [WorkRefusal, CliError, ItemIdError, ItemsUnreadableError]

/** What the agent is told when a `work` call fails in a way it can act on, as one safe line, since paths and git's own words are in it; null for any other failure. */
export function refusalOf(error: unknown): string | null {
  const known = REFUSALS.find(kind => error instanceof kind)

  return known === undefined ? null : safeLine((error as Error).message)
}

/** Reads the input of a `work` call; a string says what is wrong with it. */
export function readWorkInput(raw: Record<string, unknown>): WorkInput | string {
  const action = WORK_ACTIONS.find(candidate => candidate === raw.action)
  const slug = text(raw.slug) || null
  const branch = text(raw.branch)
  const goal = oneLine(text(raw.goal))
  const issues = raw.issues === undefined || Array.isArray(raw.issues) ? issueRefs(raw.issues) : 'issues must be a list such as ["#42"].'

  if (typeof issues === 'string') return issues

  if (slug !== null && !isPlanSlug(slug)) return 'slug must be one plain folder name (letters, digits, ., _ and -), such as 2026-12-12-csv-export.'

  switch (action) {
    case undefined:
      return `action must be one of ${WORK_ACTIONS.join(', ')}.`
    case 'draft':
      return slug === null ? 'draft needs slug, the folder name of the plan.' : { action, slug, issues }
    case 'ready':
    case 'approve':
      return { action, slug }
    case 'branch':
      return branch === '' ? 'branch needs branch, one that ## Stacks declares.' : { action, slug, branch }
    case 'start':
      return goal === '' || branch === '' ? 'start needs goal and branch.' : { action, goal, branch, base: text(raw.base) || null, issues }
  }
}
