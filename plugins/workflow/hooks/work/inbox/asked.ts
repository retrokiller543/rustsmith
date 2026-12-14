import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Question, Renumbered } from '../../../types'

const asked = atom({ plugin: 'workflow', key: 'asked' } as const, [] as string[])

let here = new Set<string>()

const unwritten = new Set<string>()

/** What tells a question from another: the worktree it is about and its number. */
export function questionIdentity({ worktree, id }: Pick<Question, 'worktree' | 'id'>): string {
  return `${worktree ?? ''}\n${id}`
}

/** Reads which questions this session asked from its own state, which a reload of the plugin and a resume keep, and adds those whose write was refused, which the state does not hold. They are kept for the drawings that cannot wait for it. */
export async function readAsked($: EngineInterface): Promise<void> {
  here = new Set([...(await read($, asked)), ...unwritten])
}

/** Whether this session asked the question itself, so that its answer goes to this session's lead. A question another session asked, or one whose asker is unknown, is not. */
export function isAskedHere(question: Pick<Question, 'worktree' | 'id'>): boolean {
  return here.has(questionIdentity(question))
}

/** Writes the stored list together with the identities not written yet, and lets those go that a successful write held. */
async function writeAsked($: EngineInterface, change: (current: readonly string[]) => string[]): Promise<void> {
  let sent: string[] = []

  await update($, asked, current => {
    sent = [...unwritten]

    return change(current)
  })

  for (const key of sent) unwritten.delete(key)
}

/** Keeps that this session asked the question. When the write is refused, the question stays asked here in memory, also after the state is read again. */
export async function rememberAsked($: EngineInterface, question: Pick<Question, 'worktree' | 'id'>): Promise<void> {
  const identity = questionIdentity(question)

  here = new Set([...here, identity])
  unwritten.add(identity)

  await writeAsked($, current => [...new Set([...current, ...unwritten])])
}

/** Follows the questions that were given a new number when they were saved, and forgets those that no longer exist among `open`. */
export async function followAsked($: EngineInterface, renamed: readonly Renumbered[], open: readonly Pick<Question, 'worktree' | 'id'>[]): Promise<void> {
  const exists = new Set(open.map(questionIdentity))
  const moved = (key: string) => renamed.find(entry => questionIdentity({ worktree: entry.worktree, id: entry.from }) === key)
  const next = (current: readonly string[]) => [...new Set(current.map(key => (moved(key) === undefined ? key : questionIdentity({ worktree: moved(key)?.worktree ?? null, id: moved(key)?.to ?? '' }))))].filter(key => exists.has(key))
  const followed = next([...here])
  const pending = next([...unwritten])

  if (JSON.stringify(followed) === JSON.stringify([...here]) && JSON.stringify(pending) === JSON.stringify([...unwritten])) return

  here = new Set(followed)
  unwritten.clear()

  for (const key of pending) unwritten.add(key)

  await writeAsked($, current => [...new Set([...next(current), ...unwritten])])
}
