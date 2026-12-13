import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { isReviewingIn } from '../findings/report'
import { writtenGate } from '../gate/digest'
import { rowText } from '../gate/model'
import { refreshLocal } from '../local'
import { runningIn } from '../runs'
import { defaultBranchOf } from '../ship/facts'
import { codeSpan, safeLine } from '../ship/model'
import { isProtected, NO_DEFAULT } from '../ship/refusals'
import type { BoardItem } from '../state'
import { isInside } from '../state'
import { endAsked } from './consent'
import { branchFacts, checkoutOfBranch, hasPassed } from './facts'
import type { MergedBranch, WorkBranch, WorkItem } from './model'
import { branchesIn, itemId, itemName, withBranch } from './model'
import { boardItem } from './progress'
import type { FreshPull } from './pulls'
import { readPulls } from './pulls'
import { changeItem } from './registry'
import type { Kept, Removable } from './removal'
import { keptFor, removableOf, removeBranch, removeDraft } from './removal'
import { dropReviews } from './review'
import { handoffProblems } from './stages'
import type { Place } from './tool'
import { WorkRefusal } from './tool'

/** A branch at its handoff: its pull request as just read, null for one whose merge was recorded, and why it is not ready. */
type Handed = { branch: WorkBranch; pull: FreshPull | null; problems: string[] }

const SHORT = 8

/** The refusal of a call whose item another session took or ended meanwhile. */
function lost(item: WorkItem): WorkRefusal {
  return new WorkRefusal(`${itemName(item)} is no longer registered to this session.`)
}

/** Changes an item as the registry holds it now, only while this session still holds it. */
async function changeOwn($: EngineInterface, { repo, session }: Place, item: WorkItem, change: (held: WorkItem) => WorkItem) {
  await changeItem($, repo, itemId(item), held => {
    if (held?.session !== session) throw lost(item)

    return change(held)
  })
}

/** Ends the entry of an item of this session, with the approved text of a plan and the questions asked about it. The entry goes after the text, so a call that stopped in between can be made again. */
export async function endWork($: EngineInterface, { repo, session }: Place, item: WorkItem) {
  if (item.kind === 'plan') await dropReviews($, repo, item.slug)

  if (!(await endAsked($, repo, itemId(item), session))) throw lost(item)
}

/** The branches of an item that can be finished; refuses a plan that has none yet. */
function branchesOfApproved(item: WorkItem): WorkBranch[] {
  const branches = branchesIn(item)

  if (branches.length === 0) throw new WorkRefusal(`The plan ${itemName(item)} is not approved yet, so it has no branches.`)

  return branches
}

/** The pull requests of branches as the forge holds them now, or a refusal that says what was not done without them. */
async function pullsOrRefuse($: EngineInterface, repo: string, branches: readonly WorkBranch[], undone: string): Promise<Map<string, FreshPull>> {
  if (branches.length === 0) return new Map()

  return readPulls($, repo, branches).catch((error: unknown) => {
    throw new WorkRefusal(`${undone}, since its pull requests could not be read: ${messageOf(error)}`)
  })
}

/** Why a merged pull request says nothing about a branch, or null: no worktree of the branch was registered, so one of its name may be older work, also when a local branch is there. */
function nameProblem(pull: FreshPull | null): string | null {
  return pull?.isNameOnly === true && pull.facts.state === 'merged' ? `it has no registered worktree, so #${pull.facts.number}, a merged pull request of the same name, may be older work; action branch registers one, also for a branch made by hand` : null
}

/** Why the pull request of a branch is not what its worktree holds, or null. The merged one whose number is kept for the branch needs no such match: the forge may have rebased it. */
function headProblem(branch: WorkBranch, pull: FreshPull | null): string | null {
  const head = checkoutOfBranch(branch)?.head ?? null
  const isOwnMerged = pull?.facts.state === 'merged' && pull.facts.number === branch.pull

  return pull === null || head === null || head === pull.commit || isOwnMerged ? null : `its worktree is at ${head.slice(0, SHORT)} and #${pull.facts.number} at ${pull.commit.slice(0, SHORT)}; push or pull first`
}

/** What a branch holds, for a person: the tasks of a plan by title, or the goal of small work. */
function holds({ item, progress }: BoardItem, branch: WorkBranch): string {
  const units = (progress?.tasks ?? []).filter(task => branch.tasks.includes(task.id))

  return item.kind === 'act' ? item.goal : units.map(unit => `${unit.id} ${unit.title}`.trim()).join(', ') || branch.tasks.join(', ')
}

/** The summary of one branch as an item of a Markdown list: its pull request, with what it holds, the findings its gate deferred and what nobody could tell as items below it. */
function summaryOf(entry: BoardItem, { branch, pull }: Handed): string[] {
  const checkout = checkoutOfBranch(branch)
  const gate = checkout === null ? null : writtenGate(checkout)
  const deferred = (gate?.rows ?? []).filter(row => row.disposition === 'deferred')
  const heading = [branch.pull === null && pull === null ? '' : `#${pull?.facts.number ?? branch.pull}`, codeSpan(branch.name), pull?.facts.state === 'merged' || pull === null ? '(merged)' : '', pull?.url ?? '']
  const notes = [
    gate === null ? 'No gate is known for it here, so deferred findings may be missing.' : null,
    gate !== null && !hasPassed(checkout) ? 'Its gate does not cover it as it is now.' : null,
    pull?.facts.ci === null && pull.facts.state !== 'merged' ? 'It has no CI.' : null,
    pull?.facts.isConflicted === null && pull.facts.state !== 'merged' ? 'The forge does not say whether it conflicts with its base.' : null,
  ].filter(note => note !== null)

  const rows = [`Holds: ${holds(entry, branch)}`, ...deferred.map(row => `Deferred: ${rowText(row)}${row.reason === '' ? '' : ` (${row.reason})`}`), ...notes]

  return [`- ${safeLine(heading.filter(part => part !== '').join(' '))}`, ...rows.map(row => `  - ${safeLine(row)}`)]
}

/** Hands an item of this session to the person for review: refused until every branch is merged or green, read from the forge now, naming each one that is not. The summary is kept with the item, where Needs you shows it. */
export async function handoff($: EngineInterface, place: Place, item: WorkItem): Promise<string> {
  const name = itemName(item)
  const branches = branchesOfApproved(item)

  await refreshLocal($)

  const entry = await boardItem($, place.repo, item, place.session)
  const pulls = await pullsOrRefuse($, place.repo, branches.filter(branch => branch.merged === undefined), `${name} is not handed off`)
  const handed = branches.map((branch): Handed => {
    const pull = pulls.get(branch.name) ?? null
    const problems = [...handoffProblems({ ...branchFacts(entry, branch), pull: pull?.facts ?? null }), nameProblem(pull), headProblem(branch, pull)]

    return { branch, pull, problems: problems.filter(problem => problem !== null) }
  })
  const red = handed.filter(({ problems }) => problems.length > 0)

  if (red.length > 0) throw new WorkRefusal(`${name} is not handed off, since not every branch is green: ${red.map(({ branch, problems }) => `${branch.name} (${problems.join(', ')})`).join('; ')}.`)

  const handedOffAt = new Date(await $.clock.now()).toISOString()
  const summary = handed.flatMap(one => summaryOf(entry, one)).join('\n')

  await changeOwn($, place, item, held => handed.reduce<WorkItem>((now, { branch, pull }) => withBranch(now, branch.name, { pull: pull?.facts.number ?? branch.pull }), { ...held, handedOffAt, handoff: summary }))

  return `${name} is handed off: the person has this summary in Needs you.\n\n${summary}\n\nKeep watching its pull requests; once all are merged, call work with action cleanup.`
}

/** What became of a merged branch at a cleanup: why it, or what is left of it, stays, null once it is gone, and the local commit it had, for the person to get it back, null when that was the merged one or there was none. */
type Outcome = { reason: string | null; local: string | null }

/** Whether a merged branch may go, or why it stays: protected, in use by this session, an agent or a reviewer, or holding what the merged pull requests of its item, `all`, do not. */
async function judged($: EngineInterface, repo: string, branch: MergedBranch, all: readonly MergedBranch[], defaultBranch: string): Promise<Removable | Kept> {
  const { name, worktree } = branch

  if (isProtected(name, defaultBranch)) return { reason: 'it is a protected branch' }

  if (worktree !== null && isInside(await $.session.cwd(), worktree)) return { reason: `this session is in its worktree ${worktree}; leave it first` }

  if (worktree !== null && (runningIn(worktree).size > 0 || isReviewingIn(worktree))) return { reason: `an agent still works in ${worktree}` }

  return removableOf($, repo, branch, all)
}

/** Removes one merged branch of an item, or answers why it, or what is left of it, stays. The merge is recorded first, since the tasks of later branches are read from it once the worktree is gone; a record that fails stops the whole cleanup. */
async function removeMerged($: EngineInterface, place: Place, item: WorkItem, branch: MergedBranch, all: readonly MergedBranch[], defaultBranch: string): Promise<Outcome> {
  const { name, merged, pull } = branch
  const found = await judged($, place.repo, branch, all, defaultBranch).catch(keptFor)

  if ('reason' in found) return { reason: found.reason, local: null }

  const local = found.head === merged ? null : found.head

  await changeOwn($, place, item, held => withBranch(held, name, { merged, pull }))

  return removeBranch($, place.repo, branch, found).then(
    () => ({ reason: null, local }),
    (error: unknown) => ({ reason: messageOf(error), local }),
  )
}

/** The branches of an item with the merge each one has, recorded earlier or read from the forge now; refuses when one is not merged, or was never registered with a worktree. */
async function mergedBranches($: EngineInterface, repo: string, item: WorkItem): Promise<MergedBranch[]> {
  const undone = `${itemName(item)} is not cleaned up`
  const branches = branchesOfApproved(item)
  const pulls = await pullsOrRefuse($, repo, branches.filter(branch => branch.merged === undefined), undone)
  const read = branches.map((branch): MergedBranch | string => {
    const pull = pulls.get(branch.name) ?? null
    const named = nameProblem(pull)
    const merged = branch.merged ?? (pull?.facts.state === 'merged' ? pull.commit : '')

    if (named === null && merged !== '') return { ...branch, merged, pull: pull?.facts.number ?? branch.pull, isByName: pull !== null && pull.facts.number !== branch.pull }

    return `${branch.name} (${named ?? (pull === null ? 'no pull request' : `#${pull.facts.number} is ${pull.facts.state}`)})`
  })
  const open = read.filter(one => typeof one === 'string')

  if (open.length > 0) throw new WorkRefusal(`${undone}, since not every pull request is merged: ${open.join('; ')}. Nothing was removed.`)

  return read.filter(one => typeof one !== 'string')
}

/** Cleans up after an item of this session once every pull request of it is merged: its worktrees, local branches and records, then the draft, the approved text and the entry. What cannot go safely stays and is named, and the entry with it, so the call can be made again; whatever an earlier call removed is passed over. */
export async function cleanup($: EngineInterface, place: Place, item: WorkItem): Promise<string> {
  const name = itemName(item)
  const defaultBranch = await defaultBranchOf($, place.repo)
  const gone: string[] = []
  const kept: string[] = []

  if (defaultBranch === null) throw new WorkRefusal(NO_DEFAULT)

  const branches = await mergedBranches($, place.repo, item)

  for (const branch of branches) {
    const { reason, local } = await removeMerged($, place, item, branch, branches, defaultBranch)
    const was = local === null ? '' : ` (its local commit was ${local})`

    if (reason === null) gone.push(`${branch.name}${was}`)
    else kept.push(safeLine(`${branch.name}: ${reason}${was}`))
  }

  if (kept.length === 0 && item.kind === 'plan') await removeDraft($, place.repo, item.slug).catch((error: unknown) => kept.push(safeLine(`its draft: ${messageOf(error)}`)))

  if (kept.length > 0) {
    return [`${name} stays registered, since not everything could go.`, `Gone: ${gone.join(', ') || 'nothing'}.`, 'Left in place:', ...kept.map(line => `- ${line}`), 'Solve these without forcing anything, then call work with action cleanup again.'].join('\n')
  }

  await endWork($, place, item)

  return `${name} is cleaned up: the worktrees, local branches and records of ${gone.join(', ')} are gone, and so is its entry.`
}
