import type { EngineInterface } from 'claude-code'

import { fieldsOf, listOf, updateStore } from '../decisions'
import type { ActItem, PlanItem, Stack, WorkBranch, WorkItem } from './model'
import { itemId } from './model'

/** What the store key of a repository holds: the work items its sessions registered, and any entry this version does not read, kept as it was. */
type ItemsRecord = { version: 1; items: unknown[] }

const ITEMS_LOST = 'this change to the work items was not kept'

function stringOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function stringsOf(value: unknown): string[] | null {
  return Array.isArray(value) && value.every(entry => typeof entry === 'string') ? (value as string[]) : null
}

function numberOrNull(value: unknown): number | null | undefined {
  if (value === null) return null

  return typeof value === 'number' ? value : undefined
}

function textOrNull(value: unknown): string | null | undefined {
  if (value === null) return null

  return typeof value === 'string' ? value : undefined
}

/** A field entries of an older version lack, as an object to spread: empty when it is not there. */
function textUnder<K extends string>(key: K, value: unknown): Partial<Record<K, string>> {
  return (typeof value === 'string' ? { [key]: value } : {}) as Partial<Record<K, string>>
}

function readBranch(raw: unknown): WorkBranch | null {
  const { name, tasks, worktree, pull, merged } = fieldsOf(raw)
  const tasksRead = stringsOf(tasks)
  const worktreeRead = textOrNull(worktree)
  const pullRead = numberOrNull(pull)

  if (typeof name !== 'string' || tasksRead === null || worktreeRead === undefined || pullRead === undefined) return null

  return { name, tasks: tasksRead, worktree: worktreeRead, pull: pullRead, ...textUnder('merged', merged) }
}

/** One stored stack of branches; null when it does not read whole. */
export function readStack(raw: unknown): Stack | null {
  const { name, base, branches } = fieldsOf(raw)

  if (typeof name !== 'string' || typeof base !== 'string' || !Array.isArray(branches)) return null

  const read = branches.map(readBranch)

  return read.every(branch => branch !== null) ? { name, base, branches: read } : null
}

function readApproval(raw: unknown): PlanItem['approved'] | undefined {
  if (raw === null) return null

  const { digest, at } = fieldsOf(raw)

  return typeof digest === 'string' && typeof at === 'string' ? { digest, at } : undefined
}

function readPlan(entry: Record<string, unknown>): PlanItem | null {
  const { session, slug, draft, issues, stacks, approved, handedOffAt } = entry
  const issuesRead = stringsOf(issues)
  const approvedRead = readApproval(approved)
  const handedRead = textOrNull(handedOffAt)

  if (typeof session !== 'string' || typeof slug !== 'string' || typeof draft !== 'string') return null

  if (issuesRead === null || !Array.isArray(stacks) || approvedRead === undefined || handedRead === undefined) return null

  const stacksRead = stacks.map(readStack)

  if (!stacksRead.every(stack => stack !== null)) return null

  return { kind: 'plan', session, slug, draft, issues: issuesRead, stacks: stacksRead, approved: approvedRead, handedOffAt: handedRead, ...textUnder('handoff', entry.handoff) }
}

function readAct(entry: Record<string, unknown>): ActItem | null {
  const { session, goal, issues, base, branch, handedOffAt } = entry
  const issuesRead = stringsOf(issues)
  const branchRead = readBranch(branch)
  const handedRead = textOrNull(handedOffAt)

  if (typeof session !== 'string' || typeof goal !== 'string' || typeof base !== 'string') return null

  if (issuesRead === null || branchRead === null || handedRead === undefined) return null

  return { kind: 'act', session, goal, issues: issuesRead, base, branch: branchRead, handedOffAt: handedRead, ...textUnder('handoff', entry.handoff) }
}

function readItem(raw: unknown): WorkItem | null {
  const entry = fieldsOf(raw)

  if (entry.kind === 'plan') return readPlan(entry)

  return entry.kind === 'act' ? readAct(entry) : null
}

/** Where a repository's work items are kept in the mod's store, which no agent can write. */
export function itemsKey(repo: string): string {
  return `workflow:items:${repo}`
}

/** The work items a stored value holds; an entry that does not read whole is left out, and a value of another shape reads as none. */
export function parseItems(raw: unknown): WorkItem[] {
  return listOf(raw, 'items').map(readItem).filter(item => item !== null)
}

/** Every work item registered in a repository, by every session. */
export async function itemsIn($: EngineInterface, repo: string): Promise<WorkItem[]> {
  return parseItems(await $.store.get(itemsKey(repo)))
}

/** The plan a session registered last in a repository, or null; a session may hold two once its first is at Review or later. */
export async function planOf($: EngineInterface, repo: string, session: string): Promise<PlanItem | null> {
  const items = await itemsIn($, repo)

  return items.findLast((item): item is PlanItem => item.kind === 'plan' && item.session === session) ?? null
}

/** A change that answered an item other than the one it was asked to change: the id it was given, and the id of what it answered. */
export class ItemIdError extends Error {
  constructor(
    readonly id: string,
    readonly got: string,
  ) {
    super(`the work item ${id} cannot be changed into ${got}`)
  }
}

/** What the mod's store keeps for a repository, as a person is told of it. */
const KEPT = { items: 'work items', reviews: 'plan approvals', consents: 'answers about work given up or taken over' } as const

/** The work items, plan approvals or other answers of a repository are stored in a version or shape this one does not read, which a newer version of the plugin may have written; nothing was changed. */
export class ItemsUnreadableError extends Error {
  constructor(
    readonly repo: string,
    what: keyof typeof KEPT,
  ) {
    super(`the ${KEPT[what]} of ${repo} are stored in a version or shape this version of the plugin does not read, so a newer version of it may have written them; nothing was changed`)
  }
}

/** The entries a stored value of a repository lists under `key`, read or not; none when nothing is stored. Throws an `ItemsUnreadableError` when the value is there in a version or shape this one does not know, which an overwrite would lose. */
export function entriesOf(held: unknown, key: keyof typeof KEPT, repo: string): unknown[] {
  if (held === undefined || held === null) return []

  const { version, [key]: entries } = fieldsOf(held)

  if (version === 1 && Array.isArray(entries)) return entries

  throw new ItemsUnreadableError(repo, key)
}

/** Rejects with an `ItemsUnreadableError` when the work items of a repository are stored in a version or shape this one does not read. `itemsIn` answers none then, which is right for a view but not for a decision: no plan would be frozen, and no branch taken. */
export async function requireReadable($: EngineInterface, repo: string) {
  entriesOf(await $.store.get(itemsKey(repo)), 'items', repo)
}

/** Every work item of a repository, for a decision about who holds what: rejects with an `ItemsUnreadableError` when the stored value or any entry in it does not read, since that entry may hold the branch or worktree in question. */
export async function everyItem($: EngineInterface, repo: string): Promise<WorkItem[]> {
  const held = await $.store.get(itemsKey(repo))
  const items = parseItems(held)

  if (items.length !== entriesOf(held, 'items', repo).length) throw new ItemsUnreadableError(repo, 'items')

  return items
}

/**
 * Changes one item of a repository, found by `itemId`: `change` gets the item held now, or null
 * when there is none, and every item held now, and answers the item to keep, which must have the same id. The item keeps its
 * place in the list, and a new one goes last, so the list is in order of registration. Entries that
 * do not read stay as they are, in their place. It runs again on a fresh read when another session
 * wrote in between, and the write is kept beside theirs. Rejects after the last try, with an
 * `ItemIdError` when `change` answers an item of another id, and with an `ItemsUnreadableError` when
 * the stored value is of a version or shape this one does not read. Answers the item kept.
 */
export async function changeItem(
  $: EngineInterface,
  repo: string,
  id: string,
  change: (held: WorkItem | null, items: readonly WorkItem[]) => WorkItem,
): Promise<WorkItem> {
  let kept: WorkItem | null = null

  await updateStore($, itemsKey(repo), { what: `the work items of ${repo}`, lost: ITEMS_LOST }, held => {
    const entries = entriesOf(held, 'items', repo)
    const read = entries.map(readItem)
    const at = read.findIndex(item => item !== null && itemId(item) === id)
    const next = change(read[at] ?? null, read.filter(item => item !== null))

    if (itemId(next) !== id) throw new ItemIdError(id, itemId(next))

    kept = next

    return { version: 1, items: at < 0 ? [...entries, next] : entries.map((entry, index) => (index === at ? next : entry)) } satisfies ItemsRecord
  })

  return kept as unknown as WorkItem
}

/** Takes one item out of a repository, found by `itemId` and held by `session` when one is given, leaving the others and the entries that do not read, and puts `next` of it last when that is given; answers whether it was there. Rejects with an `ItemsUnreadableError` when the stored value is of a version or shape this one does not read. */
async function takeOut($: EngineInterface, repo: string, id: string, session: string | null, next?: (item: WorkItem) => WorkItem): Promise<boolean> {
  let wasHeld = false

  await updateStore($, itemsKey(repo), { what: `the work items of ${repo}`, lost: ITEMS_LOST }, held => {
    const entries = entriesOf(held, 'items', repo)
    const read = entries.map(readItem)
    const isHeld = (item: WorkItem | null) => item !== null && itemId(item) === id && (session === null || item.session === session)
    const item = read.find(isHeld) ?? null

    wasHeld = item !== null

    return { version: 1, items: [...entries.filter((_, index) => !isHeld(read[index] ?? null)), ...(item === null || next === undefined ? [] : [next(item)])] } satisfies ItemsRecord
  })

  return wasHeld
}

/** Removes one item from a repository, found by `itemId`, and only while `session` holds it when one is given; answers whether it was there. Rejects as `takeOut` does. */
export async function endItem($: EngineInterface, repo: string, id: string, session: string | null = null): Promise<boolean> {
  return takeOut($, repo, id, session)
}

/** Moves one item from a session to another in one write, as the one registered last, since a session works on its newest plan; answers whether the first session still held it. Rejects as `takeOut` does. */
export async function moveItem($: EngineInterface, repo: string, id: string, from: string, to: string): Promise<boolean> {
  return takeOut($, repo, id, from, item => ({ ...item, session: to }))
}
