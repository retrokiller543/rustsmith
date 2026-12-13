export const WORK_ACTIONS = ['draft', 'ready', 'approve', 'branch', 'start'] as const

/** One action of the `work` tool: draft a plan, show it as ready, approve it, make a branch's worktree, or start an act. */
export type WorkAction = (typeof WORK_ACTIONS)[number]

/** One branch of a stack: the tasks it holds, its worktree once the mod made one, and its pull request once opened. */
export type WorkBranch = {
  name: string
  tasks: string[]
  worktree: string | null
  pull: number | null
}

/** One stack of a plan: its branches in order, each based on the one before, the bottom one on `base`. */
export type Stack = {
  name: string
  base: string
  branches: WorkBranch[]
}

/** A plan the session registered: its draft, the issues it names, its stacks, and the person's approval of the draft as it was. */
export type PlanItem = {
  kind: 'plan'
  session: string
  slug: string
  draft: string
  issues: string[]
  stacks: Stack[]
  approved: { digest: string; at: string } | null
  handedOffAt: string | null
}

/** A small piece of work done without a plan: its goal, the issues it names, and the one branch it runs on. */
export type ActItem = {
  kind: 'act'
  session: string
  goal: string
  issues: string[]
  base: string
  branch: WorkBranch
  handedOffAt: string | null
}

/** Any work the registry holds: a plan or an act. */
export type WorkItem = PlanItem | ActItem

/** A finished draft that waits on the person, as Needs you shows it; `text` is the exact text they are asked about, and `digest` names it. */
export type ReadyPlan = { repo: string; slug: string; digest: string; title: string; detail: string; text: string }

/** What names an item in its repository: a plan's slug, which a draft has before it has branches, or an act's branch. */
export function itemId(item: WorkItem): string {
  return item.kind === 'plan' ? `plan:${item.slug}` : `act:${item.branch.name}`
}
