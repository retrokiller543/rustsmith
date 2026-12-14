import type { EngineInterface, On, RenderElement, RenderInput } from 'claude-code'

import { messageOf } from './errors'
import { reviewView } from './findings/pane'
import { drawNeedsYou, viewKeys } from './inbox/pane'
import { actionsOn as workActions, workView } from './items/pane'
import { TAB_NAMES, tabCounts, waitingCount } from './pane-titles'
import { noteDrawn, type Place, placeAt, readPlace, type Tab, WORK_PANE } from './panes'
import { press } from './seats'
import { actionsOn as tasksActions, tasksView } from './tasks/pane'
import { drawReview } from './view/review'
import { drawFailed, drawTab, tabBar } from './view/tab-bar'
import { drawTasks } from './view/tasks'
import { drawWork } from './view/work'
import { drawWorkbenchPane } from './workbench/pane'

/** Draws a tab that has no controls below what it holds: the Work, Tasks and Review tabs. */
async function drawContent($: EngineInterface, e: RenderInput<'Pane'>, tab: Exclude<Tab, 'inbox'>): Promise<RenderElement> {
  const elements = $.ui.resolve(e)
  const columns = e.props.bodyColumns

  if (tab === 'work') return drawWork(elements, { ...(await workView($, waitingCount())), columns }, workActions($))

  if (tab === 'tasks') return drawTasks(elements, { ...(await tasksView($)), columns }, tasksActions($))

  const { view, actions } = await reviewView($, { elements, surface: e.surface, columns, isBeside: false })

  return drawReview(elements, { ...view, columns }, actions)
}

/** Draws the view of a place: the Workbench, Needs you as the tab or the Reader, or another tab. */
async function drawView($: EngineInterface, e: RenderInput<'Pane'>, place: Place, bar: RenderElement | null): Promise<RenderElement> {
  const { seat, tab } = place

  if (seat === 'workbench') return drawWorkbenchPane($, e, place)

  if (seat === 'reader' || tab === 'inbox') return drawNeedsYou($, e, place, bar)

  return drawTab($.ui.resolve(e), bar, await drawContent($, e, tab), viewKeys($, place, e.props.isFocused))
}

/** Draws the sidebar's pane: the tab bar with the tab the person is on, or the full view they opened. One that cannot be drawn says why, between the tab bar and the keys, so that the others stay in reach. */
async function drawPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const { placement, isFocused: hasKeyboard } = e.props
  const elements = $.ui.resolve(e)

  noteDrawn(placement)

  const place = placeAt(placement, await readPlace($))
  const { seat, tab } = place
  const bar = seat === 'dock' ? tabBar(elements, { tab, counts: tabCounts(), hasKeyboard }, to => void press($, 'dock', to)) : null

  return drawView($, e, place, bar).catch((error: unknown) =>
    drawFailed(elements, bar, `${seat === 'dock' ? TAB_NAMES[tab] : 'This view'} could not be drawn: ${messageOf(error)}`, viewKeys($, place, hasKeyboard)),
  )
}

/** Draws the one pane of the sidebar. */
export function registerPane(on: On) {
  on('ui.render', { component: 'Pane', requestId: WORK_PANE }, drawPane)
}
