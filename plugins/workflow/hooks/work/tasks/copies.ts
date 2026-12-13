import type { EngineInterface } from 'claude-code'

import type { PlanItem } from '../items/model'
import { copyIn } from '../plan'
import { draftPath } from './plan-path'
import type { Denied, Target } from './target'
import { missing, resolved } from './target'

/** The target of a plan's copy in a worktree, only when its real path is exactly `<real worktree>/docs/plans/<slug>/plan.md`: a link to another plan, or to a file elsewhere, is refused. Null when the copy is not there. */
export async function copyTarget($: EngineInterface, worktree: string, slug: string): Promise<Target | Denied | null> {
  const path = copyIn(worktree, slug)
  const own = (await $.fs.exists(path)) ? await resolved($, path) : null

  if (own === null) return null

  const home = await resolved($, worktree)

  if (own.realPath === undefined || home?.realPath === undefined) return { deny: `${path} could not be resolved.` }

  if (own.realPath !== copyIn(home.realPath.replace(/\/$/, ''), slug)) return { deny: `${path} is not the plan ${slug}: a link leads it to ${own.realPath}.` }

  return { worktree, planPath: path, realPath: own.realPath }
}

/** The target of a plan's draft, in the base checkout: its path with every link followed must stay in the checkout's own `.tasks/drafts`. */
export async function draftTarget($: EngineInterface, repo: string, plan: PlanItem): Promise<Target | Denied> {
  const draft = await resolved($, plan.draft)
  const home = await resolved($, repo)

  if (draft === null) return missing(plan.draft)

  if (draft.realPath === undefined || home?.realPath === undefined) return { deny: `${plan.draft} could not be resolved.` }

  if (draft.realPath !== draftPath(home.realPath, plan.slug)) return { deny: `${plan.draft} is not the draft of ${plan.slug}: a link leads it elsewhere.` }

  return { worktree: repo, planPath: plan.draft, realPath: draft.realPath }
}
