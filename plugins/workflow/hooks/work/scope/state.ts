import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { fieldsOf } from '../decisions'
import { messageOf } from '../errors'
import { repaint } from '../state'
import { AUTO, type Scope } from './model'

const scope = atom({ plugin: 'workflow', key: 'scope' } as const, AUTO)

let latest: Scope = AUTO
let told = ''

/** The scope a stored value holds; `auto` for a value that names none, which another version of the mod may have written. */
function scopeOf(held: unknown): Scope {
  const { kind, repo, id } = fieldsOf(held)

  if (kind === 'none') return { kind: 'none' }

  return kind === 'item' && typeof repo === 'string' && repo !== '' && typeof id === 'string' && id !== '' ? { kind, repo, id } : AUTO
}

/** The scope of the session. Rejects when the store cannot be read, so that a scope that is unknown is never taken for `auto`. */
export async function readScope($: EngineInterface): Promise<Scope> {
  latest = scopeOf(await read($, scope))

  return latest
}

/** The scope of the session for what must go on without it, such as a question being asked; a scope that cannot be read is told in a toast, once for as long as it stays unreadable, and stands for `auto`. */
export async function readScopeOrTell($: EngineInterface): Promise<Scope> {
  return readScope($).then(
    found => {
      told = ''

      return found
    },
    (error: unknown) => {
      const problem = `The scope could not be read: ${messageOf(error)}`

      if (problem !== told) $.ui.toast(problem)

      told = problem

      return AUTO
    },
  )
}

/** The scope as it was last read or kept, for the drawings that cannot wait for the store, such as the band. */
export function lastScope(): Scope {
  return latest
}

/** Keeps the scope of the session and has the views drawn again. Rejects when it cannot be kept, and then the scope stays as it was. */
export async function attach($: EngineInterface, next: Scope) {
  await update($, scope, () => next)
  latest = next
  repaint($)
}

/** Sets the scope back to `auto`, which shows the work of this session, and has the views drawn again only when it was something else. Rejects when the scope cannot be read or kept. */
export async function showOwnWork($: EngineInterface) {
  if ((await readScope($)).kind !== 'auto') await attach($, AUTO)
}
