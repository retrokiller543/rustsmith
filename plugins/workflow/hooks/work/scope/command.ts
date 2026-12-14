import type { EngineInterface } from 'claude-code'

import { baseName } from '../base-name'
import { branchesIn, workName } from '../items/model'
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

/** The names an item answers to: a plan's slug and every branch of it, an act's branch. */
function namesOf(entry: BoardItem): string[] {
  return [...new Set([workName(entry.item), ...branchesIn(entry.item).map(branch => branch.name)])]
}

/** Whether the items on the board come from more than one repository. */
function isSeveralRepos(): boolean {
  return new Set(board.items.map(entry => entry.repo)).size > 1
}

/** The name of an item with the folder of its repository. */
function qualifiedName(entry: BoardItem): string {
  return `${baseName(entry.repo)}:${workName(entry.item)}`
}

/** The names that can be attached, one for each item, each with the folder of its repository when several repositories are listed. */
function listed(): string[] {
  const several = isSeveralRepos()

  return board.items.map(entry => (several ? qualifiedName(entry) : workName(entry.item)))
}

/** The repositories on the board whose work items were never read. */
function unreadRepos(): string[] {
  return [...new Set(board.checkouts.map(checkout => checkout.repo))].filter(isUnread)
}

/** The text that lists what can be attached, after the reason nothing was; it says which repositories could not be read, and never that no work is registered while one was not. */
function candidates(reason: string): string {
  const names = listed()
  const unread = unreadRepos()
  const unreadText = `The work items of ${unread.join(', ')} could not be read.`

  if (names.length === 0) return unread.length === 0 ? `${reason} No work is registered, so nothing can be attached.` : `${reason} ${unreadText} Nothing can be attached.`

  return `${reason} Attach one of: ${names.join(', ')}.${unread.length === 0 ? '' : ` ${unreadText}`}`
}

/** The items a name picks: `<folder>:<name>` the item of that folder, a bare name every item that answers to it. */
function matching(name: string): BoardItem[] {
  const split = name.indexOf(':')
  const folder = split > 0 ? name.slice(0, split) : null
  const bare = folder === null ? name : name.slice(split + 1)
  const inFolder = board.items.filter(entry => baseName(entry.repo) === folder && namesOf(entry).includes(bare))

  return inFolder.length > 0 ? inFolder : board.items.filter(entry => namesOf(entry).includes(name))
}

/** The result of `/work attach`: the scope to keep and what the person is told, or only what they are told when nothing changes. */
export type Attaching = { scope: Scope | null; text: string }

/** What `/work attach <name>` does, read from the board: `none` detaches, a name that picks one item attaches it, and any other name changes nothing and lists what can be attached. */
export function attaching(name: string): Attaching {
  if (name === '') return { scope: null, text: candidates('Say which work to attach.') }

  if (name === DETACH) return { scope: { kind: 'none' }, text: 'No work is attached now.' }

  const [one, ...more] = matching(name)

  if (one === undefined) return { scope: null, text: candidates(`No work is named ${name}.`) }

  if (more.length > 0) {
    const several = [one, ...more].map(qualifiedName)

    return { scope: null, text: `${name} names several works; say which: ${several.join(', ')}.` }
  }

  return { scope: { kind: 'item', ...refOf(one) }, text: `Attached ${attachedTitle(one)}.` }
}

/** Runs `/work attach <name>`: keeps the scope when the name picks one item, and returns what to tell. Rejects when the scope cannot be kept. */
export async function attachCommand($: EngineInterface, name: string): Promise<Attaching> {
  const done = attaching(name)

  if (done.scope !== null) await attach($, done.scope)

  return done
}
