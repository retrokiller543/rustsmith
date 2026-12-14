import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Question, Renumbered } from '../../../types'

const asked = atom({ plugin: 'workflow', key: 'asked' } as const, [] as string[])

let here = new Set<string>()

/** What tells a question from another: the worktree it is about and its number. */
export function questionIdentity({ worktree, id }: Pick<Question, 'worktree' | 'id'>): string {
  return `${worktree ?? ''}\n${id}`
}

/** Reads which questions this session asked from its own state, which a reload of the plugin and a resume keep, and keeps them for the drawings that cannot wait for it. */
export async function readAsked($: EngineInterface): Promise<void> {
  here = new Set(await read($, asked))
}

/** Whether this session asked the question itself, so that its answer goes to this session's lead. A question another session asked, or one whose asker is unknown, is not. */
export function isAskedHere(question: Pick<Question, 'worktree' | 'id'>): boolean {
  return here.has(questionIdentity(question))
}

/** Keeps that this session asked the question. */
export async function rememberAsked($: EngineInterface, question: Pick<Question, 'worktree' | 'id'>): Promise<void> {
  here = new Set([...here, questionIdentity(question)])

  await update($, asked, current => [...new Set([...current, questionIdentity(question)])])
}

/** Follows the questions that were given a new number when they were saved, and forgets those that no longer exist among `open`. */
export async function followAsked($: EngineInterface, renamed: readonly Renumbered[], open: readonly Pick<Question, 'worktree' | 'id'>[]): Promise<void> {
  const exists = new Set(open.map(questionIdentity))
  const moved = (key: string) => renamed.find(entry => questionIdentity({ worktree: entry.worktree, id: entry.from }) === key)
  const next = (current: readonly string[]) => [...new Set(current.map(key => (moved(key) === undefined ? key : questionIdentity({ worktree: moved(key)?.worktree ?? null, id: moved(key)?.to ?? '' }))))].filter(key => exists.has(key))

  if (JSON.stringify(next([...here])) === JSON.stringify([...here])) return

  await update($, asked, current => next(current))
  here = new Set(next([...here]))
}
