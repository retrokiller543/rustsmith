export const WORK_ACTIONS = ['draft', 'ready', 'approve', 'branch', 'start', 'handoff', 'cleanup', 'give-up', 'take-over'] as const

/** One action of the `work` tool: draft a plan, show it as ready, approve it, make a branch's worktree, start an act, hand work to the person for review, clean up after its merge, give it up, or take it over from a session that is gone. */
export type WorkAction = (typeof WORK_ACTIONS)[number]

/** One branch of a stack: the tasks it holds, its worktree once the mod made one, its pull request once handed off or merged, and the last commit of that pull request once cleanup recorded its merge. */
export type WorkBranch = {
  name: string
  tasks: string[]
  worktree: string | null
  pull: number | null
  merged?: string
}

/** A branch whose merge is known: `merged` is the last commit its pull request had. `isByName` says that only the branch's name led to that pull request: the registry keeps no merge of the branch, and not this number. */
export type MergedBranch = WorkBranch & { merged: string; isByName: boolean }

/** One stack of a plan: its branches in order, each based on the one before, the bottom one on `base`. */
export type Stack = {
  name: string
  base: string
  branches: WorkBranch[]
}

/** A plan the session registered: its draft, the issues it names, its stacks, the person's approval of the draft as it was, and once handed off when, with the summary the person got. */
export type PlanItem = {
  kind: 'plan'
  session: string
  slug: string
  draft: string
  issues: string[]
  stacks: Stack[]
  approved: { digest: string; at: string } | null
  handedOffAt: string | null
  handoff?: string
}

/** A small piece of work done without a plan: its goal, the issues it names, the one branch it runs on, and once handed off when, with the summary the person got. */
export type ActItem = {
  kind: 'act'
  session: string
  goal: string
  issues: string[]
  base: string
  branch: WorkBranch
  handedOffAt: string | null
  handoff?: string
}

/** Any work the registry holds: a plan or an act. */
export type WorkItem = PlanItem | ActItem

/** A finished draft that waits on the person, as Needs you shows it; `text` is the exact text they are asked about, and `digest` names it. */
export type ReadyPlan = { repo: string; slug: string; digest: string; title: string; detail: string; text: string }

/** The actions that only the person's own answer allows. */
export const CONSENT_KINDS = ['give-up', 'take-over'] as const

/** What a question to the person is about: what happens to which item of which repository, the approval it has, the session that holds it, the one that asks, and the title and detail the person is shown. An answer counts only while all of it still holds. */
export type ConsentAbout = { repo: string; kind: (typeof CONSENT_KINDS)[number]; id: string; approvedAt: string | null; owner: string; asker: string; title: string; detail: string }

/** Such a question as Needs you shows it, told from one asked later by `askedAt`. */
export type Consent = ConsentAbout & { askedAt: string }

/** The branches of an item, in order: those of a plan's stacks, or the one of an act. */
export function branchesIn(item: WorkItem): WorkBranch[] {
  return item.kind === 'plan' ? item.stacks.flatMap(stack => stack.branches) : [item.branch]
}

/** The item with one of its branches changed. */
export function withBranch(item: WorkItem, name: string, change: Partial<WorkBranch>): WorkItem {
  const changed = (branch: WorkBranch) => (branch.name === name ? { ...branch, ...change } : branch)

  return item.kind === 'plan' ? { ...item, stacks: item.stacks.map(stack => ({ ...stack, branches: stack.branches.map(changed) })) } : { ...item, branch: changed(item.branch) }
}

/** What a person calls an item: a plan's slug, or an act's goal. */
export function itemName(item: WorkItem): string {
  return item.kind === 'plan' ? item.slug : item.goal
}

/** The name the work tool knows an item by: a plan's slug, an act's branch. */
export function workName(item: WorkItem): string {
  return item.kind === 'plan' ? item.slug : item.branch.name
}

/** The title of a finished draft in Needs you, which the agent that put it there is told too. */
export function readyTitle(title: string): string {
  return `Approve this plan: ${title}`
}

/** What names a plan in its repository: its slug, as an id that no act's branch shares. */
export function planId(slug: string): string {
  return `plan:${slug}`
}

/** What names an item in its repository: a plan's slug, which a draft has before it has branches, or an act's branch. */
export function itemId(item: WorkItem): string {
  return item.kind === 'plan' ? planId(item.slug) : `act:${item.branch.name}`
}
