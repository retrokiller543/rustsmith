import type { EngineInterface } from 'claude-code'

import { orTell } from '../errors'
import { collectInbox } from '../inbox/collect'
import { readExpanded, toggleExpanded } from '../inbox/expanded'
import { readQuestions } from '../inbox/questions'
import { tellLead } from '../lead-message'
import type { WaitingCount } from '../pane-titles'
import { type Outside, outsideOf } from '../scope/inbox'
import type { Scope } from '../scope/model'
import { attach } from '../scope/attach'
import { readScope } from '../scope/state'
import { goTo } from '../seats'
import type { WorkActions, WorkView } from '../view/work'
import { planWork } from '../view/work-plan'

/** What the controls of the tab do. Each tells the person itself when it fails, and only the press that opens the pane is waited for. Clean up and Take over only ask the lead, in the person's name; they run nothing. */
export function actionsOn($: EngineInterface): WorkActions {
  return {
    toggle: key => void orTell($, 'The item could not be folded', toggleExpanded($, key)),
    openNeedsYou: () => orTell($, 'Needs you could not be shown', goTo($, 'dock', 'inbox')),
    cleanUp: name => void orTell($, 'The lead could not be told', tellLead($, { kind: 'clean-up', name })),
    takeOver: name => void orTell($, 'The lead could not be told', tellLead($, { kind: 'take-over', name })),
    attach: scope => void orTell($, 'The work could not be attached', attach($, scope)),
  }
}

/** What waits in Needs you outside the shown work; null when Needs you cannot be read, which the tab draws as unknown. */
async function readOutside($: EngineInterface, scope: Scope): Promise<Outside | null> {
  return readQuestions($).then(
    book => outsideOf(collectInbox(book), scope),
    () => null,
  )
}

/** What the Work tab is drawn from but its columns: the work the scope shows and the rest as the board holds them, with the folds that are open, and the count of what waits in Needs you as given. The Workbench has no count, since Needs you stands beside the tab. Rejects when the scope cannot be read. */
export async function workView($: EngineInterface, waiting: WaitingCount): Promise<Omit<WorkView, 'columns'>> {
  const unfolded = new Set(await readExpanded($))
  const scope = await readScope($)

  return { plan: planWork(scope, await readOutside($, scope)), unfolded, waiting }
}
