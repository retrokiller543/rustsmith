import type { EngineInterface } from 'claude-code'

import { openQuestions, parsePlan, workUnits } from '../plan'
import type { BoardItem, ItemProgress } from '../state'
import { copyTarget, draftTarget } from '../tasks/copies'
import { branchesOf, mergedTasks } from './checks'
import { mergedTexts } from './merged'
import type { PlanItem, WorkItem } from './model'
import { itemsIn, requireReadable } from './registry'

/** One copy of a plan that exists and may be read: where it is and what it holds. */
export type Copy = { path: string; text: string }

/** The copies of a plan that may be read, and why the others were left out. */
export type Copies = { copies: Copy[]; refusals: string[] }

/** The copies of a plan that exist: in each branch's worktree, in the base checkout, and its draft. A copy is read only at its own place, `<real worktree>/docs/plans/<slug>/plan.md` or the draft's; one a link leads elsewhere is left out and its reason kept. */
export async function copiesOf($: EngineInterface, repo: string, plan: PlanItem): Promise<Copies> {
  const worktrees = [...new Set([...branchesOf(plan.stacks).flatMap(branch => branch.worktree ?? []), repo])]
  const targets = await Promise.all(worktrees.map(worktree => copyTarget($, worktree, plan.slug)))
  const draft = (await $.fs.exists(plan.draft)) ? await draftTarget($, repo, plan) : null
  const found = [...targets, draft]
  const copies = await Promise.all(found.flatMap(target => (target === null || 'deny' in target ? [] : [$.fs.read(target.realPath).then(text => ({ path: target.planPath, text }))])))

  return { copies, refusals: found.flatMap(target => (target !== null && 'deny' in target ? [target.deny] : [])) }
}

/** The progress of a plan read from its copies, the first one giving its structure; null when there is none. `merged` are the texts of the plan on the remote-tracking branches of the stacks' bases: their ticked units are merged, and count as ticked. */
export function progressOf(slug: string, copies: readonly string[], merged: readonly string[] = []): ItemProgress | null {
  const first = copies[0]

  if (first === undefined) return null

  const tasks = mergedTasks([...copies, ...merged])
  const units = workUnits(tasks)

  return {
    slug,
    done: units.filter(task => task.done).length,
    total: units.length,
    tasks,
    questions: openQuestions(first),
    files: parsePlan('', first).files,
    merged: new Set(merged.flatMap(text => parsePlan('', text).tasks.filter(task => task.done).map(task => task.id))),
  }
}

/** A work item as the board holds it: a plan with the progress its copies show (`found`, when the caller read them already), and the merged part of it as git holds it. Rejects when git cannot say what is merged. */
export async function boardItem($: EngineInterface, repo: string, item: WorkItem, session: string, found?: Copies): Promise<BoardItem> {
  const isMine = item.session === session

  if (item.kind === 'act') return { repo, item, progress: null, refusals: [], isMine }

  const { copies, refusals } = found ?? (await copiesOf($, repo, item))

  return { repo, item, progress: progressOf(item.slug, copies.map(copy => copy.text), await mergedTexts($, repo, item)), refusals, isMine }
}

/** The work items of a repository as the board holds them. Rejects with an `ItemsUnreadableError` when the registry is stored in a version or shape this one does not read. */
export async function readItems($: EngineInterface, repo: string): Promise<BoardItem[]> {
  await requireReadable($, repo)

  const items = await itemsIn($, repo)
  const session = items.length === 0 ? '' : await $.session.id()

  return Promise.all(items.map(item => boardItem($, repo, item, session)))
}
