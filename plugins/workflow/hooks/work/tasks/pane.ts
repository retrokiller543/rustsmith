import type { EngineInterface } from 'claude-code'

import { orTell } from '../errors'
import { readExpanded, toggleExpanded } from '../inbox/expanded'
import type { TasksActions, TasksView } from '../view/tasks'
import { readScope } from '../scope/state'
import { planTasks } from '../view/tasks-plan'

/** What the controls of the tab do. Nothing waits for them, so a fold that fails tells the person itself. */
export function actionsOn($: EngineInterface): TasksActions {
  return { toggle: key => void orTell($, 'The branch could not be folded', toggleExpanded($, key)) }
}

/** What the Tasks tab is drawn from but its columns: the plans the scope shows as the board holds them, with the finished branches that are unfolded. Rejects when the scope cannot be read. */
export async function tasksView($: EngineInterface): Promise<Omit<TasksView, 'columns'>> {
  const unfolded = new Set(await readExpanded($))

  return { plan: planTasks(unfolded, await readScope($)), unfolded }
}
