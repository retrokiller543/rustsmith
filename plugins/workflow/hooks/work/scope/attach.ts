import type { EngineInterface } from 'claude-code'

import { syncCounts } from '../pane-titles'
import { repaint } from '../state'
import { AUTO, type Scope } from './model'
import { keepScope, readScope } from './state'

/** Keeps the scope of the session, counts what waits in Needs you again for the work it shows, and has the views drawn again. Rejects when the scope cannot be kept, and then it stays as it was; a count that cannot be read fails nothing. */
export async function attach($: EngineInterface, next: Scope) {
  await keepScope($, next)
  await syncCounts($)
  repaint($)
}

/** Sets the scope back to `auto`, which shows the work of this session, and has the views drawn again only when it was something else. Rejects when the scope cannot be read or kept. */
export async function showOwnWork($: EngineInterface) {
  if ((await readScope($)).kind !== 'auto') await attach($, AUTO)
}
