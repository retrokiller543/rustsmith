import { folded, plain } from '../one-line'
import { parsePlan, prose } from '../plan'
import { isBranchName } from '../ship/input'
import { safeLine } from '../ship/model'
import { isProtected } from '../ship/refusals'
import type { PlanTask } from '../state'
import type { Stack, WorkBranch, WorkItem } from './model'

const ORIGIN = 'origin/'
const KEPT_BY_GIT = /^(refs|heads|tags|remotes|origin)\//i
const TITLE = /^# (.+)$/m
/** The line of a plan that is not a task to build: the review of its branches. */
export const REVIEW_TASK = 'Review'

/** The branches of a plan's stacks, in order. */
export function branchesOf(stacks: readonly Stack[]): WorkBranch[] {
  return stacks.flatMap(stack => stack.branches)
}

/** The stacks with the worktree of one branch set. What was known of a pull request or a merge of it goes: the branch is worked on again, and that one is not about the new work. */
export function withWorktree(stacks: readonly Stack[], name: string, worktree: string): Stack[] {
  return stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => (branch.name === name ? { name, tasks: branch.tasks, worktree, pull: null } : branch)) }))
}

/** What keeps work off these branches and bases, or null: a base spelled as the remote's branch, a branch whose name git reads as a ref of another kind, so `origin/main` would mean two things, or a protected branch. */
function placeProblem(bases: readonly string[], names: readonly string[], defaultBranch: string): string | null {
  const remote = bases.find(base => base.startsWith(ORIGIN))
  const ref = names.find(name => KEPT_BY_GIT.test(name))
  const closed = names.find(name => isProtected(name, defaultBranch))

  if (remote !== undefined) return `write the base ${remote} as ${remote.slice(ORIGIN.length)}`

  if (ref !== undefined) return `${ref} reads as a ref git keeps itself; name the branch otherwise`

  return closed === undefined ? null : `${closed} is a protected branch; work goes on a branch of its own`
}

/** What keeps small work from starting on a branch, or null. */
export function startProblem(branch: string, base: string, defaultBranch: string): string | null {
  const bad = [branch, base].find(name => !isBranchName(name))

  if (bad !== undefined) return `"${bad}" is not a plain branch name (letters, digits, ., _, / and -, starting with a letter or digit)`

  return placeProblem([base], [branch], defaultBranch)
}

/** What keeps stacks that `parseStacks` read from being made, or null: what `placeProblem` names, or two branches git cannot hold together, as it cannot hold `a` and `a/b`. */
export function stacksProblem(stacks: readonly Stack[], defaultBranch: string): string | null {
  const names = branchesOf(stacks).map(branch => branch.name)
  const inside = names.find(name => names.some(other => name.startsWith(`${other}/`)))
  const problem = placeProblem(stacks.map(stack => stack.base), names, defaultBranch)

  return problem ?? (inside === undefined ? null : `git cannot hold ${inside} beside the branch it starts with`)
}

/** Who else has a branch, in the registry and in any case: another plan, or another session's act; null when it is free for this plan (`slug`) or act (no slug) of this session. */
export function claimProblem(items: readonly WorkItem[], name: string, session: string, slug: string | null): string | null {
  const isHeld = (branch: WorkBranch) => folded(branch.name) === folded(name)
  const holder = items.find(item => (item.kind === 'plan' ? item.slug !== slug && branchesOf(item.stacks).some(isHeld) : item.session !== session && isHeld(item.branch)))

  if (holder === undefined) return null

  return holder.kind === 'plan' ? `${name} is a branch of the plan ${holder.slug}` : `${name} is the branch of another session's work`
}

/** The tasks and steps of a plan's copies, each once and in order of first appearance, ticked when any copy has it ticked: each branch's copy ticks its own. */
export function mergedTasks(copies: readonly string[]): PlanTask[] {
  const merged = new Map<string, PlanTask>()

  for (const task of copies.flatMap(text => parsePlan('', text).tasks)) {
    const held = merged.get(task.id)

    merged.set(task.id, held === undefined ? task : { ...held, done: held.done || task.done })
  }

  return [...merged.values()]
}

/** Whether every task of a plan but Review is ticked in one of its copies; a plan without tasks is not done. */
export function isBuilt(copies: readonly string[]): boolean {
  const tasks = mergedTasks(copies).filter(task => task.id !== REVIEW_TASK)

  return tasks.length > 0 && tasks.every(task => task.done)
}

/** A plan's heading on one line, or its slug when it has none. */
export function planTitle(text: string, slug: string): string {
  return plain(safeLine(TITLE.exec(prose(text))?.[1] ?? slug))
}

/** What the person sees of a finished draft: where to read it, its stacks with the tasks on each branch, and its tasks by title. */
export function planDetail(draft: string, stacks: readonly Stack[], text: string): string {
  const tasks = parsePlan('', text).tasks.filter(task => task.parent === null)
  const rows = stacks.map(stack => `${stack.name} on ${stack.base}: ${stack.branches.map(branch => `${branch.name} (${branch.tasks.join(', ')})`).join(' → ')}`)

  return [draft, ...rows, `Tasks: ${tasks.map(task => `${task.id} ${task.title}`.trim()).join(' · ')}`].map(row => plain(safeLine(row))).join('\n')
}
