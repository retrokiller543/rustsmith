import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { SeenNotices } from '../../../types'
import { fieldsOf } from '../decisions'
import { DONE_PREFIX } from '../watch/model'
import { NewerVersionError } from '../watch/version'
import { markAnswered } from './collect'

const VERSION = 1

export const EMPTY_SEEN: SeenNotices = { version: VERSION, keys: [] }
const seen = atom({ plugin: 'workflow', key: 'seen' } as const, EMPTY_SEEN)

/** The keys a stored value holds: the plain list from before it had a version, or the known version; null for anything else, which a newer version of the plugin may have written. */
function keysOf(held: unknown): string[] | null {
  const { version, keys } = fieldsOf(held)
  const current = version === VERSION ? keys : null
  const listed = Array.isArray(held) ? held : current

  return Array.isArray(listed) ? listed.filter(key => typeof key === 'string') : null
}

/** The stored value with its keys changed, or just as it is when it does not read. */
function withKeys(held: SeenNotices, change: (keys: string[]) => string[]): SeenNotices {
  const keys = keysOf(held)

  return keys === null ? held : { version: VERSION, keys: change(keys) }
}

/** Hides the notices the person pressed Seen on in an earlier load: the keys are kept in the store beside the drafts. */
export async function hydrateSeen($: EngineInterface) {
  for (const key of keysOf(await read($, seen)) ?? []) markAnswered(key)
}

/** Hides a notice now, and keeps that across a reload unless a newer version of the plugin wrote the stored list. It sends nothing to the lead. */
export async function markSeen($: EngineInterface, key: string) {
  markAnswered(key)
  await update($, seen, held => withKeys(held, keys => (keys.includes(key) ? keys : [...keys, key])))
}

/** Forgets the notices of the watch that it no longer lists, so the store holds only what could still show. The watch does not know of a handoff, so one that was seen stays seen. Rejects with a `NewerVersionError`, changing nothing, when the stored list is of a version this one does not know. */
export async function pruneSeen($: EngineInterface, listed: readonly string[]) {
  const current = keysOf(await read($, seen))
  const isKept = (key: string) => !key.startsWith(DONE_PREFIX) || listed.includes(key)

  if (current === null) throw new NewerVersionError('The list of notices you marked as seen is')

  if (current.every(isKept)) return

  await update($, seen, held => withKeys(held, keys => keys.filter(isKept)))
}
