import { prose } from '../plan'
import type { PlanTask, Tier } from '../state'

const AGENTS: Record<Tier, string> = {
  junior: 'workflow:junior-implementer',
  standard: 'workflow:implementer',
  senior: 'workflow:senior-implementer',
}
const BRANCH = /^\*\*Branch:\*\*\s*(\S+)/m
const LONG_TITLE = 50

/** What a brief is built from: the plan, its worktree and branch, the unit to build, the task a step belongs to, and notes from earlier units. */
export type BriefInput = { planPath: string; worktree: string; branch: string | null; unit: PlanTask; parent: PlanTask | null; notes: string | null }

/** The subagent type that builds a task of a tier. */
export function agentFor(tier: Tier): string {
  return AGENTS[tier]
}

/** The short description given to a unit's agent: its title, its ID when untitled, cut to 50 characters. */
export function descriptionFor(unit: PlanTask): string {
  const title = unit.title === '' ? unit.id : unit.title

  return title.length > LONG_TITLE ? title.slice(0, LONG_TITLE - 1).trimEnd() + '…' : title
}

/** A task as a brief names it: `T2 — Parse`, or its ID alone when untitled. */
function headOf(task: PlanTask): string {
  return task.title === '' ? task.id : `${task.id} — ${task.title}`
}

/** The branch named by the plan's Branch line outside code fences, or null. */
export function branchOf(text: string): string | null {
  return BRANCH.exec(prose(text))?.[1] ?? null
}

/** The prompt an implementer subagent gets for a unit: the plan, the worktree, the task or step, and any notes from earlier units. */
export function briefFor(input: BriefInput): string {
  const { planPath, worktree, branch, unit, parent, notes } = input
  const reads = parent === null ? `the line of ${unit.id}` : `the lines of ${parent.id} and ${unit.id}`
  const lines = [
    `Build ${unit.id} of the plan ${planPath}.`,
    '',
    ...(branch === null ? [] : [`**Branch:** ${branch}`]),
    `**Worktree:** ${worktree}`,
    `**Plan:** ${planPath}`,
    `**Task:** ${headOf(unit)}`,
    ...(parent === null ? [] : [`**Part of:** ${headOf(parent)}`]),
    '',
    `Read the plan's Goal, Approach and Rules check, then ${reads}. Build only ${unit.id}, in the worktree above. Leave plan.md alone: the lead verifies the work and ticks it.`,
  ]

  if (notes) {
    lines.push('', `**From earlier units:** ${notes}`)
  }

  return lines.join('\n')
}
