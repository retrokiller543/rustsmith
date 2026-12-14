import type { EngineInterface } from 'claude-code'

import { board } from '../state'
import { isUnmerged } from './facts'
import { notGoneReason } from './sessions'

/** Reads which sessions that hold unmerged work are gone, each once, and keeps them on the board, so that nothing is read while drawing. A session found gone stays gone; one that still runs, or that nobody can tell about, is asked again at the next refresh. */
export async function readGone($: EngineInterface) {
  const holders = new Set(board.items.filter(entry => !entry.isMine && isUnmerged(entry)).map(({ item }) => item.session))
  const asked = [...holders].filter(session => !board.gone.has(session))
  const found = await Promise.all(asked.map(async session => ((await notGoneReason($, session)) === null ? session : null)))

  for (const session of found) {
    if (session !== null) board.gone.add(session)
  }
}
