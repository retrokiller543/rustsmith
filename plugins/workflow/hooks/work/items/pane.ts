import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { orTell } from '../errors'
import { readExpanded, toggleExpanded } from '../inbox/expanded'
import { tellLead } from '../lead-message'
import { INBOX_PANE } from '../panes'
import { waitingCount } from '../pane-titles'
import { openSeat, placed } from '../seats'
import { drawWork, type WorkActions } from '../view/work'
import { planWork } from '../view/work-plan'

/** What the controls of the tab do. Nothing waits for them, so each tells the person itself when it fails. Clean up only asks the lead, in the person's name; it runs nothing. */
export function actionsOn($: EngineInterface): WorkActions {
  return {
    toggle: key => void orTell($, 'The item could not be folded', toggleExpanded($, key)),
    openNeedsYou: () => void orTell($, 'Needs you could not be shown', placed(openSeat($, 'dock', INBOX_PANE))),
    cleanUp: name => void orTell($, 'The lead could not be told', tellLead($, { kind: 'clean-up', name })),
  }
}

/** Draws the Work tab: the items as the board holds them, with the ones that are unfolded, and the count of what waits in Needs you as the titles last counted it. */
export async function drawWorkPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const unfolded = new Set(await readExpanded($))

  return drawWork($.ui.resolve(e), { plan: planWork(unfolded), unfolded, waiting: waitingCount(), columns: e.props.bodyColumns }, actionsOn($))
}
