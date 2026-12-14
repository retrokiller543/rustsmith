import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { orTell } from '../errors'
import { readExpanded, toggleExpanded } from '../inbox/expanded'
import { drawTasks, type TasksActions } from '../view/tasks'
import { planTasks } from '../view/tasks-plan'

/** What the controls of the tab do. Nothing waits for them, so a fold that fails tells the person itself. */
export function actionsOn($: EngineInterface): TasksActions {
  return { toggle: key => void orTell($, 'The branch could not be folded', toggleExpanded($, key)) }
}

/** Draws the Tasks tab: the plans as the board holds them, with the finished branches that are unfolded. */
export async function drawTasksPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const unfolded = new Set(await readExpanded($))

  return drawTasks($.ui.resolve(e), { plan: planTasks(unfolded), unfolded, columns: e.props.bodyColumns }, actionsOn($))
}
