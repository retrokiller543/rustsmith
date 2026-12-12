import type { Access, Activity, IsNew } from './model'
import { activityId, isAccount } from './model'

/** What each permission of a forge allows; GitHub answers `write` for `maintain` and `read` for `triage`. */
const ACCESS: Readonly<Record<string, Access>> = {
  owner: 'writer',
  admin: 'writer',
  write: 'writer',
  read: 'stranger',
  none: 'stranger',
}

/** What one person may do in a repository, as the API of both forges returns it. */
export type Permission = { permission?: string }

/** Whether each person the forge was asked about may write, by login. */
export type Permissions = ReadonlyMap<string, Access>

/** The posts of one pull request by kind, each list as its forge returns it. */
type Posts<T> = Readonly<Record<Activity['kind'], readonly T[]>>

/** The posts not seen before: only their authors are worth asking the forge about. */
export function newPosts<T extends { id: number }>(posts: Posts<T>, isNew: IsNew): T[] {
  return (['comment', 'review', 'inline'] as const).flatMap(kind => posts[kind].filter(post => isNew(activityId(kind, post.id))))
}

/** What the forge says one person may do; `unknown` when it does not answer, which it only does for an account that may see that. */
async function askAccess(login: string, ask: (login: string) => Promise<Permission>): Promise<Access> {
  const { permission } = await ask(login).catch((): Permission => ({}))

  return ACCESS[permission ?? ''] ?? 'unknown'
}

/** Asks the forge once about each of these people; the account in use may write and is not asked about. */
export async function readPermissions(
  logins: readonly (string | undefined)[],
  account: string | null,
  ask: (login: string) => Promise<Permission>,
): Promise<Permissions> {
  const people = [...new Set(logins.map(login => login ?? ''))].filter(login => login !== '')
  const answers = people.map(async (login): Promise<[string, Access]> => [login, isAccount(login, account) ? 'writer' : await askAccess(login, ask)])

  return new Map(await Promise.all(answers))
}
