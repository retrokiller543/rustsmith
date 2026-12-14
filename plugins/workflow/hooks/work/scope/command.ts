import type { EngineInterface } from 'claude-code'

import { branchesIn, itemId, workName } from '../items/model'
import { board, type BoardItem } from '../state'
import { attach } from './attach'
import { attachedTitle } from './title'
import { isUnread, refOf, type Scope } from './model'

/** The word that detaches the session from its work. */
export const DETACH = 'none'

/** What the command is called by `/work`. */
export const ATTACH = 'attach'

/** What the usage of the command says about it. */
export const ATTACH_USAGE = `${ATTACH} <name | ${DETACH}>`

/** How well a name picks an item: an exact name of the work first, and a branch of a plan after it. */
type Rank = 0 | 1

/** The parts of a repository's path from its folder up, each with one more parent folder, and last the whole path: `/w/a/app` is `app`, then `a/app`, then `w/a/app`, then `/w/a/app`. The whole path tells apart `/app` from `/srv/app`, whose longest form without it is the same. */
function folderForms(repo: string): string[] {
  const parts = repo.split('/').filter(part => part !== '')

  return [...parts.map((_, index) => parts.slice(parts.length - 1 - index).join('/')), repo]
}

/** The names an item answers to, each with its rank: its work name and its id (`plan:csv`, `act:fix/x`) exactly, any other branch of it second, and each of them again after any of the repository's folder forms and a colon. */
function namesOf(entry: BoardItem): Map<string, Rank> {
  const exact = [workName(entry.item), itemId(entry.item)]
  const others = branchesIn(entry.item).map(branch => branch.name)
  const bare: [string, Rank][] = [...exact.map((name): [string, Rank] => [name, 0]), ...others.map((name): [string, Rank] => [name, 1])]
  const qualified = folderForms(entry.repo).flatMap(folder => bare.map(([name, rank]): [string, Rank] => [`${folder}:${name}`, rank]))
  const names = new Map<string, Rank>()

  for (const [name, rank] of [...bare, ...qualified]) names.set(name, Math.min(names.get(name) ?? rank, rank) as Rank)

  return names
}

/** The items a name picks: those it names best, so that the exact name of a work wins over a branch of other work. */
function matching(name: string): BoardItem[] {
  const ranked = board.items.flatMap(entry => {
    const rank = namesOf(entry).get(name)

    return rank === undefined ? [] : [{ entry, rank }]
  })
  const best = Math.min(...ranked.map(({ rank }) => rank))

  return ranked.filter(({ rank }) => rank === best).map(({ entry }) => entry)
}

/** Whether the items on the board come from more than one repository. */
function isSeveralRepos(): boolean {
  return new Set(board.items.map(entry => entry.repo)).size > 1
}

/** The name an item is listed by: the shortest of its forms that picks it alone, which is its work name, with the folder of its repository when several repositories are listed, and else a form that tells it from the others: its id, more parent folders, or both. */
function listedName(entry: BoardItem, isSeveral: boolean): string {
  const work = workName(entry.item)
  const id = itemId(entry.item)
  const folders = folderForms(entry.repo)
  const [nearest = entry.repo] = folders
  const forms = [isSeveral ? `${nearest}:${work}` : work, id, ...folders.flatMap(folder => [`${folder}:${work}`, `${folder}:${id}`])]

  return forms.find(form => form !== DETACH && matching(form).length === 1 && matching(form)[0] === entry) ?? `${folders.at(-1) ?? entry.repo}:${id}`
}

/** The names that can be attached, one for each item, so that each picks exactly that one. */
function listed(): string[] {
  const isSeveral = isSeveralRepos()

  return board.items.map(entry => listedName(entry, isSeveral))
}

/** The repositories on the board whose work items were never read or could not be read by the latest refresh. */
function unreadRepos(): string[] {
  return [...new Set(board.checkouts.map(checkout => checkout.repo))].filter(repo => isUnread(repo) || board.itemsFailed.has(repo))
}

/** The text that lists what can be attached, after the reason nothing was; it says which repositories could not be read, and never that no work is registered while one was not or the refresh failed. */
function candidates(reason: string, isRefreshFailed: boolean): string {
  const names = listed()
  const unread = unreadRepos()
  const unreadText = `The work items of ${unread.join(', ')} could not be read.`

  if (names.length === 0) {
    if (unread.length > 0) return `${reason} ${unreadText} Nothing can be attached.`

    return isRefreshFailed ? `${reason} Nothing can be attached.` : `${reason} No work is registered, so nothing can be attached.`
  }

  return `${reason} Attach one of: ${names.join(', ')}.${unread.length === 0 ? '' : ` ${unreadText}`}`
}

/** The result of `/work attach`: the scope to keep and what the person is told, or only what they are told when nothing changes. */
export type Attaching = { scope: Scope | null; text: string }

/** What `/work attach <name>` does, read from the board, and told whether the refresh before it failed: `none` detaches, a name that picks one item attaches it, and any other name changes nothing and lists what can be attached. */
export function attaching(name: string, isRefreshFailed = false): Attaching {
  if (name === '') return { scope: null, text: candidates('Say which work to attach.', isRefreshFailed) }

  if (name === DETACH) return { scope: { kind: 'none' }, text: 'No work is attached now.' }

  const [one, ...more] = matching(name)

  if (one === undefined) return { scope: null, text: candidates(`No work is named ${name}.`, isRefreshFailed) }

  if (more.length > 0) {
    const several = [one, ...more].map(entry => listedName(entry, true))

    return { scope: null, text: `${name} names several works; say which: ${several.join(', ')}.` }
  }

  return { scope: { kind: 'item', ...refOf(one) }, text: `Attached ${attachedTitle(one)}.` }
}

/** Runs `/work attach <name>`: keeps the scope when the name picks one item, and returns what to tell. Rejects when the scope cannot be kept. */
export async function attachCommand($: EngineInterface, name: string, isRefreshFailed: boolean): Promise<Attaching> {
  const done = attaching(name, isRefreshFailed)

  if (done.scope !== null) await attach($, done.scope)

  return done
}
