import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { branchesOf } from '../items/checks'
import { branchOwning, unmetDependencies } from '../items/facts'
import { commitPlanFile, foreignReason } from '../items/git'
import type { PlanItem, WorkBranch } from '../items/model'
import { boardItem, copiesOf } from '../items/progress'
import { itemsIn, planOf, requireReadable } from '../items/registry'
import { refreshLocal } from '../local'
import { copyIn, parsePlan } from '../plan'
import type { PlanTask } from '../state'
import { copyTarget, draftTarget } from './copies'
import type { Place, Source } from './source'
import type { Denied, Target } from './target'
import { knownCheckout, missing, namesPlan, readChecked, resolvePlan } from './target'
import type { Waits } from './waves'
import { isOpenUnit } from './waves'

/** Where a task is ticked: in the copy of the plan in the worktree of the branch of the first stack that holds it, or in the draft, which no gate covers. */
export type TickPlace = { kind: 'copy'; branch: WorkBranch } | { kind: 'draft' }

/** The plan a session registered and the base checkout of its repository. */
export type Registered = { repo: string; plan: PlanItem }

/** The plan a call works on: one this session registered, or the plan file the call names when no item has its slug. */
export type Called = { kind: 'registered'; registered: Registered } | { kind: 'file'; target: Target }

/** The plan this session registered last, in the repository its directory is in; null when the directory is in none or the session has no plan. Rejects with an `ItemsUnreadableError` when the registry cannot be read. */
export async function sessionPlan($: EngineInterface): Promise<Registered | null> {
  const repo = (await knownCheckout($, await $.session.cwd()))?.repo

  if (repo === undefined) return null

  await requireReadable($, repo)

  const plan = await planOf($, repo, await $.session.id())

  return plan === null ? null : { repo, plan }
}

/**
 * The plan a call works on. A call that names none works on this session's registered plan. A call that names one is
 * looked up in the registry of its repository by slug: this session's plan is worked as registered, another
 * session's is refused, and a plan no item has is the plan file as it is. A registry that cannot be read rejects.
 */
export async function calledPlan($: EngineInterface, input: Record<string, unknown>, tool: string): Promise<Called | Denied> {
  const registered = namesPlan(input) ? null : await sessionPlan($)

  if (registered !== null) return { kind: 'registered', registered }

  const target = await resolvePlan($, input, tool)

  if ('deny' in target) return target

  const repo = (await knownCheckout($, target.worktree))?.repo
  const slug = target.realPath.split('/').at(-2)

  if (repo === undefined) return { kind: 'file', target }

  await requireReadable($, repo)

  const plan = (await itemsIn($, repo)).find((item): item is PlanItem => item.kind === 'plan' && item.slug === slug)

  if (plan === undefined) return { kind: 'file', target }

  return plan.session === (await $.session.id()) ? { kind: 'registered', registered: { repo, plan } } : { deny: `The plan ${plan.slug} belongs to another session (${plan.session}).` }
}

/** Where a task or step is ticked: its branch's copy when that branch is in the first stack, the draft for a task of another stack, of no branch, or a line such as Review. */
export function tickPlaceOf(plan: PlanItem, id: string): TickPlace {
  const top = id.split('.')[0] ?? id
  const branch = plan.stacks[0]?.branches.find(candidate => candidate.tasks.includes(top))

  return branch === undefined ? { kind: 'draft' } : { kind: 'copy', branch }
}

/** Whether every task of a branch is ticked in a plan's text. */
export function isBranchTicked(branch: WorkBranch, tasks: readonly PlanTask[]): boolean {
  return branch.tasks.every(id => tasks.find(task => task.id === id)?.done === true)
}

/** What is said of a branch with no worktree yet. */
function noWorktree(branch: WorkBranch): string {
  return `${branch.name} has no worktree yet: make it with work, action branch`
}

/** Why a branch cannot be worked in, or null: it has no worktree yet, the folder is gone, or the worktree is not the project's own checkout of the branch. */
export async function worktreeProblem($: EngineInterface, repo: string, branch: WorkBranch): Promise<string | null> {
  const path = branch.worktree

  if (path === null) return noWorktree(branch)

  if (!(await $.fs.exists(path))) return `the worktree of ${branch.name} at ${path} is gone: make it again with work, action branch`

  return foreignReason($, repo, branch.name, path)
}

/** The source of a registered plan: all its units, each in the worktree of the branch that holds its task. Refuses a plan that is not approved, not written anywhere, or with a copy a link leads away from its place. */
export async function registeredSource($: EngineInterface, { repo, plan }: Registered): Promise<Source | Denied> {
  const { slug } = plan

  if (plan.approved === null) return { deny: `The plan ${slug} is not approved yet.` }

  await refreshLocal($)

  const found = await copiesOf($, repo, plan)
  const entry = await boardItem($, repo, plan, plan.session, found)
  const tasks = entry.progress?.tasks ?? []
  const waits: Waits = new Map(tasks.filter(isOpenUnit).map(unit => [unit.id, unmetDependencies(entry, plan, unit)]))
  const fallbacks = [plan.draft, copyIn(repo, slug)]

  if (found.refusals.length > 0) return { deny: found.refusals.join(' ') }

  if (entry.progress === null) return { deny: `The plan ${slug} is written nowhere: ${plan.draft} and its copies are missing.` }

  const problems = new Map(await Promise.all(branchesOf(plan.stacks).map(async branch => [branch.name, await worktreeProblem($, repo, branch)] as const)))

  const placeOf = (unit: PlanTask): Place | string => {
    const branch = branchOwning(plan, unit)

    if (branch === null) return `no branch holds ${unit.id}: it changes no code, so do it yourself and tick it with task_done`

    const problem = problems.get(branch.name) ?? null

    if (problem !== null || branch.worktree === null) return problem ?? noWorktree(branch)

    const planPath = [copyIn(branch.worktree, slug), ...fallbacks].find(path => found.copies.some(copy => copy.path === path))

    return planPath === undefined ? `no copy of the plan ${slug} could be read` : { worktree: branch.worktree, planPath, branch: branch.name }
  }

  return {
    name: slug,
    tasks,
    files: entry.progress.files,
    worktrees: branchesOf(plan.stacks).flatMap(branch => branch.worktree ?? []),
    placeOf,
    waits,
  }
}

/** Where `task_done` ticks, and the branch whose plan it commits when that tick was the last one of the branch (null when the call named its plan or ticked the draft). */
export type Ticking = { target: Target; commit: { repo: string; branch: WorkBranch; slug: string; worktree: string } | null }

/** The plan file a tick goes to, found from the plan or worktree the call names, else from this session's plan: the copy in the worktree of the task's branch, or the draft. */
export async function tickingFor($: EngineInterface, input: Record<string, unknown>, id: string, tool: string): Promise<Ticking | Denied> {
  const called = await calledPlan($, input, tool)

  if ('deny' in called) return called

  if (called.kind === 'file') return { target: called.target, commit: null }

  const { repo, plan } = called.registered
  const place = tickPlaceOf(plan, id)

  if (plan.approved === null) return { deny: `The plan ${plan.slug} is not approved yet.` }

  if (place.kind === 'draft') {
    const draft = await draftTarget($, repo, plan)

    return 'deny' in draft ? draft : { target: draft, commit: null }
  }

  const { branch } = place
  const worktree = branch.worktree

  if (worktree === null) return { deny: `${noWorktree(branch)}.` }

  const target = await copyTarget($, worktree, plan.slug)

  if (target === null) return missing(copyIn(worktree, plan.slug))

  return 'deny' in target ? target : { target, commit: { repo, branch, slug: plan.slug, worktree } }
}

/** What a tick adds to its reply: nothing unless every task of its branch is ticked, then that the plan is committed there, or why it is not, since the tick stays. The plan is committed as the file stands, and only in the project's own checkout of the branch. */
export async function commitLastTick($: EngineInterface, ticking: Ticking): Promise<string> {
  const { commit } = ticking

  if (commit === null) return ''

  return commitIfLast($, ticking, commit).catch((error: unknown) => ` The plan could not be committed on ${commit.branch.name}, so the tick stays: ${messageOf(error)}`)
}

/** `commitLastTick` for a tick that has a branch to commit on; rejects when a step after the tick fails. */
async function commitIfLast($: EngineInterface, { target }: Ticking, commit: NonNullable<Ticking['commit']>): Promise<string> {
  const { repo, branch, slug, worktree } = commit
  const read = await readChecked($, target).catch((error: unknown) => ({ deny: messageOf(error) }))

  if (typeof read !== 'string') return ` The plan could not be read to commit it on ${branch.name}, so the tick stays: ${read.deny}`

  if (!isBranchTicked(branch, parsePlan('', read).tasks)) return ''

  const problem = await worktreeProblem($, repo, branch)

  if (problem !== null) return ` Every task of ${branch.name} is ticked, but the plan could not be committed there, so the tick stays: ${problem}`

  const committed = await commitPlanFile($, worktree, slug)

  if (!committed.ok) return ` Every task of ${branch.name} is ticked, but the plan could not be committed there, so the tick stays: ${committed.reason}`

  return committed.isCommitted ? ` Every task of ${branch.name} is ticked: the plan is committed on it.` : ''
}
