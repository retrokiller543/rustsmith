import type { EngineInterface } from 'claude-code'

import { orTell } from '../errors'
import { refreshLocal } from '../local'
import { attach, showOwnWork } from '../scope/attach'
import { newestUnmerged } from './facts'
import { itemId } from './model'

/** Shows the work a call registered or took over. The board is read anew first, since `auto` shows the newest unmerged work of this session over every repository: the scope goes back to `auto` only when that is this work, else to the work itself, and also when the board could not be read. The call stands when the scope cannot be kept, and the person is told. */
export async function showWork($: EngineInterface, repo: string, id: string) {
  const isRead = await refreshLocal($).then(
    () => true,
    () => false,
  )
  const newest = isRead ? newestUnmerged() : null
  const isAuto = newest !== null && newest.repo === repo && itemId(newest.item) === id

  await orTell($, 'The scope could not be kept', isAuto ? showOwnWork($) : attach($, { kind: 'item', repo, id }))
}
