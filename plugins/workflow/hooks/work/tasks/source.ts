import { branchOf, parsePlan } from '../plan'
import type { PlanTask } from '../state'
import type { Target } from './target'
import type { Waits } from './waves'

/** Where one unit is built: the worktree, the plan file its implementer reads, and the branch its brief names. */
export type Place = { worktree: string; planPath: string; branch: string | null }

/** What `run_tasks` runs: the name to show for the plan, its tasks, the files of each, the worktrees its units may run in, where a unit goes (or why it cannot go anywhere), and what each unit waits on (left out when every unticked dependency counts). */
export type Source = {
  name: string
  tasks: PlanTask[]
  files: ReadonlyMap<string, readonly string[]>
  worktrees: string[]
  placeOf: (unit: PlanTask) => Place | string
  waits?: Waits
}

/** The source of one plan file in one worktree, as `run_tasks` has always read it. */
export function sourceOf(target: Target, text: string): Source {
  const place: Place = { worktree: target.worktree, planPath: target.planPath, branch: branchOf(text) }

  const { tasks, files } = parsePlan('', text)

  return { name: target.planPath, tasks, files, worktrees: [target.worktree], placeOf: () => place }
}
