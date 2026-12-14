import type { EngineInterface } from 'claude-code'

import { runChecked, succeeds } from '../cli'
import { messageOf, orTell } from '../errors'
import { openQuestions, plansDir } from '../plan'
import { queue } from '../queue'
import { excludeRecords } from '../record-files'
import { sha256Hex } from '../records'
import { attach, showOwnWork } from '../scope/attach'
import { defaultBranchOf, hasBaseOf, ORIGIN_REFS } from '../ship/facts'
import { safeLine } from '../ship/model'
import { NO_DEFAULT } from '../ship/refusals'
import { draftPath } from '../tasks/plan-path'
import { knownCheckout } from '../tasks/target'
import { branchesOf, claimProblem, isBuilt, planTitle, stacksProblem, startProblem, withWorktree } from './checks'
import { dropConsents, endAsked } from './consent'
import { addWorktree, commitPlan, mainWorktreeOf } from './git'
import type { ActItem, PlanItem, Stack, WorkItem } from './model'
import { cleanup, handoff } from './finish'
import { giveUp, itemNamed, ownItem, takeOver } from './handover'
import { itemId, readyTitle } from './model'
import { copiesOf } from './progress'
import { changeItem, itemsIn, planOf, requireReadable } from './registry'
import { approvedText, askReview, reviewOf } from './review'
import { parseStacks } from './stacks'
import type { Named, Place } from './tool'
import { readWorkInput, WorkRefusal, type WorkInput } from './tool'

const LOCAL_REFS = 'refs/heads/'

/** Runs `work` calls one at a time, so two calls never act on the same state. */
const serially = queue()

/** What a call that registered work answers, with the id of that work and whether it is the one this session registered last, which is what the scope `auto` shows. */
interface Registered {
  reply: string
  id: string
  isNewest: boolean
}

/** Whether the item `id`, as it was held before a change, is the last of this session's in the registry: a new one is added last, and an existing one keeps its place. */
function isNewestOf(items: readonly WorkItem[], session: string, id: string, held: WorkItem | null): boolean {
  const newest = items.findLast(item => item.session === session)

  return held === null || (newest !== undefined && itemId(newest) === id)
}

function refuseIf(problem: string | null) {
  if (problem !== null) throw new WorkRefusal(`${problem}.`)
}

async function planNamed($: EngineInterface, repo: string, slug: string): Promise<PlanItem | null> {
  return (await itemsIn($, repo)).find((item): item is PlanItem => item.kind === 'plan' && item.slug === slug) ?? null
}

/** The session's plan of that name, or its newest one when none is named. */
async function ownPlan($: EngineInterface, { repo, session }: Place, slug: string | null): Promise<PlanItem> {
  const plan = slug === null ? await planOf($, repo, session) : await planNamed($, repo, slug)

  if (plan === null) throw new WorkRefusal(slug === null ? 'This session has no plan; register one with action draft.' : `No plan ${slug} is registered.`)

  if (plan.session !== session) throw new WorkRefusal(`The plan ${plan.slug} belongs to another session.`)

  return plan
}

/** Changes a plan of this session as the registry holds it now, beside every item held then. */
async function changePlan($: EngineInterface, repo: string, plan: PlanItem, change: (held: PlanItem, items: readonly WorkItem[]) => PlanItem) {
  await changeItem($, repo, itemId(plan), (held, items) => {
    if (held?.kind !== 'plan' || held.session !== plan.session) throw new WorkRefusal(`The plan ${plan.slug} is no longer registered to this session.`)

    return change(held, items)
  })
}

async function draftText($: EngineInterface, { draft }: PlanItem): Promise<string> {
  if (!(await $.fs.exists(draft))) throw new WorkRefusal(`The draft ${draft} is not written yet.`)

  return $.fs.read(draft)
}

/** Refuses a second plan while this one is not built: some task besides Review is unticked in every copy of it, the base checkout's among them, where a merge brings it. An approved plan is over too once its worktrees were all removed, or when it has none yet and its text is lost, so it can never be set up; and a plan registered but never written is dropped. */
async function makeRoom($: EngineInterface, repo: string, plan: PlanItem) {
  const worktrees = branchesOf(plan.stacks).flatMap(branch => branch.worktree ?? [])
  const isThere = await Promise.all(worktrees.map(worktree => $.fs.exists(worktree)))
  const isOver = plan.approved !== null && (worktrees.length > 0 ? !isThere.includes(true) : (await approvedText($, repo, plan)) === null)
  const found = await copiesOf($, repo, plan)
  const copies = found.copies.map(copy => copy.text)

  if (plan.handedOffAt !== null || isOver || isBuilt(copies)) return

  if (plan.approved !== null || copies.length > 0) {
    throw new WorkRefusal(`This session still works on the plan ${plan.slug}; a second one can start once its tasks are all ticked.${plan.approved === null ? ` To drop it instead, delete ${plan.draft}.` : ''}`)
  }

  if (found.refusals.length > 0) throw new WorkRefusal(`The plan ${plan.slug} is not dropped, as it may be written: ${found.refusals.join(' ')}`)

  await endAsked($, repo, itemId(plan))
}

async function draft($: EngineInterface, { repo, session }: Place, { slug, issues }: WorkInput & { action: 'draft' }): Promise<Registered> {
  const held = await planNamed($, repo, slug)
  const newest = await planOf($, repo, session)
  const path = draftPath(repo, slug)
  const plan: PlanItem = { kind: 'plan', session, slug, draft: path, issues, stacks: [], approved: null, handedOffAt: null }

  if (held !== null && held.session !== session) throw new WorkRefusal(`The plan ${slug} belongs to another session; pick another slug.`)

  if (held !== null && held.approved !== null) throw new WorkRefusal(`The plan ${slug} is already approved and frozen; a new plan needs another slug.`)

  if (held === null && (await $.fs.exists(`${plansDir(repo)}/${slug}/plan.md`))) throw new WorkRefusal(`${plansDir(repo)}/${slug}/plan.md exists already; pick another slug.`)

  if (newest !== null && newest.slug !== slug) await makeRoom($, repo, newest)

  let isNewest = true

  await changeItem($, repo, itemId(plan), (now, items) => {
    if (now !== null && now.session !== session) throw new WorkRefusal(`The plan ${slug} belongs to another session; pick another slug.`)

    isNewest = isNewestOf(items, session, itemId(plan), now)

    return now?.kind === 'plan' ? { ...now, issues: issues.length > 0 ? issues : now.issues } : plan
  })

  const isHidden = await excludeRecords($, repo).then(
    () => '',
    (error: unknown) => ` (.tasks/ could not be kept out of git: ${safeLine(messageOf(error))})`,
  )

  return { reply: `Registered ${slug}. Write the draft to ${path}${isHidden}, then call work with action ready.`, id: itemId(plan), isNewest }
}

/** The ref a new branch starts from: a branch of the same plan as it stands here, else the base as origin has it, else the local base. Whole refs, since git may read a short name as a tag or as another remote's branch. */
async function startOf($: EngineInterface, repo: string, base: string, own: readonly string[]): Promise<string> {
  const local = `${LOCAL_REFS}${base}`

  if (own.includes(base)) return local

  if (await hasBaseOf($, repo, base)) return `${ORIGIN_REFS}${base}`

  if (await succeeds($, ['git', 'show-ref', '--verify', '--quiet', local], repo)) return local

  throw new WorkRefusal(`The base ${base} is neither on origin nor a local branch; fetch it or name another.`)
}

/** Refuses a branch git does not take, in git's own words, or one that belongs to other work. */
async function checkBranch($: EngineInterface, { repo, session }: Place, name: string, slug: string | null) {
  await runChecked($, ['git', 'check-ref-format', '--branch', name], repo)
  refuseIf(claimProblem(await itemsIn($, repo), name, session, slug))
}

/** Makes or finds the worktree of a branch, or refuses with the reason there can be none. */
async function worktreeFor($: EngineInterface, repo: string, branch: string, start: string): Promise<string> {
  const made = await addWorktree($, repo, branch, start)

  if (!made.ok) throw new WorkRefusal(made.reason)

  return made.worktree
}

/** Says where a branch is checked out. */
function checkedOut(branch: string, worktree: string): string {
  return `${branch} is checked out in ${safeLine(worktree)}`
}

/** Origin's default branch, without which nobody can tell whether a branch is protected. */
async function defaultOf($: EngineInterface, repo: string): Promise<string> {
  const branch = await defaultBranchOf($, repo)

  if (branch === null) throw new WorkRefusal(NO_DEFAULT)

  return branch
}

/** The stacks of a finished draft, each branch and base checked while the plan can still change: after the approval it is frozen. */
async function readyStacks($: EngineInterface, place: Place, slug: string, text: string): Promise<Stack[]> {
  const questions = openQuestions(text)
  const defaultBranch = await defaultOf($, place.repo)
  const stacks = parseStacks(text, defaultBranch)
  const earlier: string[] = []

  if (questions.length > 0) throw new WorkRefusal(`The draft has ${questions.length} open question(s), the first: ${questions[0]} Ask the person and mark each one Answered first.`)

  if (typeof stacks === 'string') throw new WorkRefusal(`The stacks of the draft cannot be used: ${stacks}.`)

  refuseIf(stacksProblem(stacks, defaultBranch))

  for (const { base, branches } of stacks) {
    await startOf($, place.repo, base, earlier)

    for (const { name } of branches) await checkBranch($, place, name, slug)

    earlier.push(...branches.map(branch => branch.name))
  }

  return stacks
}

/** Refuses to show a draft whose plan is approved: the approved text is the plan then. */
function refuseApproved({ slug, approved }: PlanItem) {
  if (approved !== null) throw new WorkRefusal(`The plan ${slug} is already approved; call work with action approve if its worktree is not there yet.`)
}

/** Shows a finished draft to the person. The plan is read again afterwards, since another process of the session may have approved it meanwhile. */
async function ready($: EngineInterface, place: Place, named: string | null): Promise<string> {
  const plan = await ownPlan($, place, named)
  const { slug } = plan

  refuseApproved(plan)

  const text = await draftText($, plan)
  const stacks = await readyStacks($, place, slug, text)
  const { answer } = await askReview($, place.repo, { slug, digest: await sha256Hex(text), text, stacks, answer: null, isWithdrawn: false })

  refuseApproved(await ownPlan($, place, slug))

  if (answer !== null) return `The person already approved this text of ${slug}; call work with action approve.`

  return `"${readyTitle(planTitle(text, slug))}" is in Needs you, and the person is notified. Their answer counts for this exact text: after an edit, call ready again. Once they approved it, call work with action approve.`
}

/** Records the person's approval of the draft as it reads now, and answers the plan as approved; only their own answer in the mod's store gives one. The branches become the plan's in the same write, so they are checked against the items held at that moment: another session may have taken one while the person was reading. An approval recorded by then stands. */
async function recordApproval($: EngineInterface, repo: string, plan: PlanItem): Promise<PlanItem> {
  const review = await reviewOf($, repo, plan.slug)

  if (review === null || review.isWithdrawn) throw new WorkRefusal(`The person was not shown ${plan.slug} as it reads now; call work with action ready.`)

  const { digest, stacks, answer } = review
  const now = await sha256Hex(await draftText($, plan))
  const approved = { digest, at: new Date(await $.clock.now()).toISOString() }

  if (now !== digest) throw new WorkRefusal(`The draft of ${plan.slug} changed after the person was shown it; call work with action ready again.`)

  if (answer === null) throw new WorkRefusal(`The plan ${plan.slug} waits on the person's answer in the Needs you tab.`)

  if (!answer.isApproved) throw new WorkRefusal(`The person did not approve ${plan.slug}; they answered "${answer.text}". Change the draft, then call work with action ready.`)

  await changePlan($, repo, plan, (held, items) => {
    if (held.approved !== null) throw new WorkRefusal(`The plan ${plan.slug} was approved by another call just now; call work with action approve again.`)

    for (const { name } of branchesOf(stacks)) refuseIf(claimProblem(items, name, plan.session, plan.slug))

    return { ...held, stacks, approved }
  })

  return { ...plan, stacks, approved }
}

/** Records the worktree of a plan's branch. An act of this session on that branch is ended, since the plan takes the branch over. */
async function recordWorktree($: EngineInterface, repo: string, plan: PlanItem, branch: string, worktree: string) {
  const act = (await itemsIn($, repo)).find(item => item.kind === 'act' && item.session === plan.session && item.branch.name === branch)

  if (act !== undefined) await endAsked($, repo, itemId(act))

  await changePlan($, repo, plan, held => ({ ...held, stacks: withWorktree(held.stacks, branch, worktree) }))
}

/** Makes the worktree of a plan's bottom branch and commits the approved text there. */
async function setUpBottom($: EngineInterface, repo: string, plan: PlanItem, text: string): Promise<string> {
  const { stacks } = plan
  const branch = stacks[0]?.branches[0]?.name ?? ''

  await checkBranch($, { repo, session: plan.session }, branch, plan.slug)

  const worktree = await worktreeFor($, repo, branch, await startOf($, repo, stacks[0]?.base ?? '', []))
  const committed = await commitPlan($, worktree, plan.slug, text)

  if (!committed.ok) throw new WorkRefusal(committed.reason)

  await recordWorktree($, repo, plan, branch, worktree)

  return `${checkedOut(branch, worktree)}, with the plan committed as docs/plans/${plan.slug}/plan.md. That file is the plan from now on, and only its ticks and ## Deviations may change.`
}

async function approve($: EngineInterface, place: Place, named: string | null): Promise<string> {
  const plan = await ownPlan($, place, named)
  const { slug, draft } = plan
  const worktree = plan.stacks[0]?.branches[0]?.worktree ?? null

  if (worktree !== null) return `${slug} is already approved and set up in ${safeLine(worktree)}.`

  const approved = plan.approved === null ? await recordApproval($, place.repo, plan) : plan
  const text = await approvedText($, place.repo, approved)

  if (text === null) throw new WorkRefusal(`The text the person approved for ${slug} is lost, and its draft holds another one. Write exactly that text to ${draft} and call work with action approve again, or start over with action draft, under another slug and with other branch names, or end this plan with action give-up, which the person must approve in Needs you.`)

  return setUpBottom($, place.repo, approved, text).catch((error: unknown) => {
    throw new WorkRefusal(`${slug} is approved, but its worktree is not set up. Solve this, then call work with action approve again to finish: ${messageOf(error)}`)
  })
}

/** Makes the worktree of a later branch of an approved plan, from the branch below it. */
async function addBranch($: EngineInterface, place: Place, { slug, branch }: WorkInput & { action: 'branch' }): Promise<string> {
  const plan = await ownPlan($, place, slug)
  const names = branchesOf(plan.stacks).map(one => one.name)
  const stack = plan.stacks.find(one => one.branches.some(({ name }) => name === branch))
  const below = stack?.branches[stack.branches.findIndex(({ name }) => name === branch) - 1]

  if (plan.approved === null) throw new WorkRefusal(`The plan ${plan.slug} is not approved yet.`)

  if (stack === undefined) throw new WorkRefusal(`${branch} is not a branch of ${plan.slug}; it declares ${names.join(', ')}.`)

  if (branch === names[0] && stack.branches[0]?.worktree === null) throw new WorkRefusal(`${branch} is the bottom branch; call work with action approve to set it up.`)

  if (below?.worktree === null) throw new WorkRefusal(`${branch} builds on ${below.name}, which has no worktree yet; make that one first.`)

  await checkBranch($, place, branch, plan.slug)

  const start = below === undefined ? await startOf($, place.repo, stack.base, names) : `${LOCAL_REFS}${below.name}`
  const worktree = await worktreeFor($, place.repo, branch, start)

  await recordWorktree($, place.repo, plan, branch, worktree)

  return `${checkedOut(branch, worktree)}, started from ${below?.name ?? stack.base} unless the branch was there already.`
}

/** Begins small work on a branch in its own worktree. Work this session had on the branch before is over: its handoff, pull request and recorded merge say nothing about the new goal, and neither does a question asked about it. */
async function start($: EngineInterface, place: Place, { goal, branch, base: named, issues }: WorkInput & { action: 'start' }): Promise<Registered> {
  const { repo, session } = place
  const defaultBranch = await defaultOf($, repo)
  const base = named ?? defaultBranch

  refuseIf(startProblem(branch, base, defaultBranch))
  await checkBranch($, place, branch, null)

  const worktree = await worktreeFor($, repo, branch, await startOf($, repo, base, []))
  const act: ActItem = { kind: 'act', session, goal, issues, base, branch: { name: branch, tasks: [], worktree, pull: null }, handedOffAt: null }
  let isAgain = false
  let isNewest = true

  await changeItem($, repo, itemId(act), (held, items) => {
    refuseIf(claimProblem(items, branch, session, null))
    isAgain = held !== null
    isNewest = isNewestOf(items, session, itemId(act), held)

    return act
  })

  if (isAgain) await dropConsents($, repo, itemId(act))

  return { reply: `${checkedOut(branch, worktree)}, for: ${goal}. Work there and stay in ${repo}.`, id: itemId(act), isNewest }
}

/** Shows the work a call registered: the scope goes back to auto when that is the work this session registered last, which `auto` shows, else to that item. The call stands when the scope cannot be kept, and the person is told. */
async function replyShowing($: EngineInterface, repo: string, { reply, id, isNewest }: Registered): Promise<string> {
  await orTell($, 'The scope could not be kept', isNewest ? showOwnWork($) : attach($, { kind: 'item', repo, id }))

  return reply
}

/** Takes over the item a call names; a plan only when this session has room for it, as for one of its own. A taken item is the last of this session's, so the scope goes back to auto. */
async function takeOverNamed($: EngineInterface, place: Place, named: Named): Promise<string> {
  const item = await itemNamed($, place, named)
  const newest = item.kind === 'plan' ? await planOf($, place.repo, place.session) : null
  const { reply, isTaken } = await takeOver($, place, item, async () => {
    if (newest !== null) await makeRoom($, place.repo, newest)
  })

  if (isTaken) await orTell($, 'The scope could not be kept', showOwnWork($))

  return reply
}

/** Runs one `work` call of the lead and answers what it did; a failure that `refusalOf` reads says why it was refused and what to do next. */
export async function runWork($: EngineInterface, raw: Record<string, unknown>, agentId: string | undefined): Promise<string> {
  const input = readWorkInput(raw)
  const cwd = await $.session.cwd()
  const repo = (await knownCheckout($, cwd))?.repo

  if (agentId !== undefined) throw new WorkRefusal('work belongs to the lead; a subagent works in the worktree it was given.')

  if (typeof input === 'string') throw new WorkRefusal(input)

  if (repo === undefined) throw new WorkRefusal(`${cwd} is not in a git repository this session knows.`)

  if ((await mainWorktreeOf($, repo))?.isBare === true) throw new WorkRefusal(`The repository of ${repo} is bare, so it has no base checkout to plan in, and work cannot be used here; make branches and worktrees with git instead.`)

  const place = { repo, session: await $.session.id() }

  return serially(async () => {
    await requireReadable($, repo)

    switch (input.action) {
      case 'draft':
        return replyShowing($, repo, await draft($, place, input))
      case 'ready':
        return ready($, place, input.slug)
      case 'approve':
        return approve($, place, input.slug)
      case 'branch':
        return addBranch($, place, input)
      case 'start':
        return replyShowing($, repo, await start($, place, input))
      case 'handoff':
        return handoff($, place, await ownItem($, place, input))
      case 'cleanup':
        return cleanup($, place, await ownItem($, place, input))
      case 'give-up':
        return giveUp($, place, await ownItem($, place, input))
      case 'take-over':
        return takeOverNamed($, place, input)
    }
  })
}
