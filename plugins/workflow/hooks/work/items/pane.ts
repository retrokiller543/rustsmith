import type { EngineInterface } from 'claude-code'

import { orTell } from '../errors'
import { readExpanded, toggleExpanded } from '../inbox/expanded'
import { tellLead } from '../lead-message'
import type { WaitingCount } from '../pane-titles'
import { goTo } from '../seats'
import type { WorkActions, WorkView } from '../view/work'
import { planWork } from '../view/work-plan'

/** What the controls of the tab do. Each tells the person itself when it fails, and only the press that opens the pane is waited for. Clean up only asks the lead, in the person's name; it runs nothing. */
export function actionsOn($: EngineInterface): WorkActions {
  return {
    toggle: key => void orTell($, 'The item could not be folded', toggleExpanded($, key)),
    openNeedsYou: () => orTell($, 'Needs you could not be shown', goTo($, 'dock', 'inbox')),
    cleanUp: name => void orTell($, 'The lead could not be told', tellLead($, { kind: 'clean-up', name })),
  }
}

/** What the Work tab is drawn from but its columns: the items as the board holds them, with the ones that are unfolded, and the count of what waits in Needs you as given. The Workbench has no count, since Needs you stands beside the tab. */
export async function workView($: EngineInterface, waiting: WaitingCount): Promise<Omit<WorkView, 'columns'>> {
  const unfolded = new Set(await readExpanded($))

  return { plan: planWork(unfolded), unfolded, waiting }
}
