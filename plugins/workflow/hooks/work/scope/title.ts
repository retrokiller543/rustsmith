import { workName } from '../items/model'
import type { BoardItem } from '../state'

/** What the pane says when no work is attached. */
export const NO_WORK = 'No work attached'

/** The name of the attached work as the panes show it: `Plan <slug>` or `Work <branch>`, with a note when another session built it, and `No work attached` without any. */
export function attachedTitle(work: BoardItem | null): string {
  if (work === null) return NO_WORK

  const name = `${work.item.kind === 'plan' ? 'Plan' : 'Work'} ${workName(work.item)}`

  return work.isMine ? name : `${name} · built by another session`
}
