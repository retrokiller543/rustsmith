import type { EngineInterface, On, RenderElement, RenderInput } from 'claude-code'

import { messageOf } from './errors'
import { reviewView } from './findings/pane'
import { drawNeedsYou, viewKeys } from './inbox/pane'
import { actionsOn as workActions, workView } from './items/pane'
import { TAB_NAMES, tabCounts, waitingCount } from './pane-titles'
import { DEFAULT_TAB, keepEnded, noteDrawn, type Place, placeAt, type Placement, readEnded, readPlace, type Tab, WORK_PANE } from './panes'
import { attached } from './scope/model'
import { readScope } from './scope/state'
import { attachedTitle } from './scope/title'
import { press } from './seats'
import { actionsOn as tasksActions, tasksView } from './tasks/pane'
import { drawReview } from './view/review'
import { drawFailed, drawTab, tabBar, titleRow } from './view/tab-bar'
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

/** The row that names the attached work, cut to the width; when the scope cannot be read, the row says so, in error colour. */
async function titleOf($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const elements = $.ui.resolve(e)
  const columns = e.props.bodyColumns

  return readScope($).then(
    scope => titleRow(elements, attachedTitle(attached(scope)), columns),
    (error: unknown) => titleRow(elements, `The attached work could not be read: ${messageOf(error)}`, columns, true),
  )
}

/** The place to draw where the engine put the pane, and why it is not the one kept: when the kept place cannot be read the pane is the Work tab, which the tab bar and the reason then stand for. */
async function placeOf($: EngineInterface, placement: Placement): Promise<{ place: Place; problem: string | null }> {
  try {
    const kept = await readPlace($)

    return { place: placeAt(placement, kept, await readEnded($)), problem: null }
  } catch (error) {
    return { place: { seat: 'dock', tab: DEFAULT_TAB }, problem: `The last tab could not be read: ${messageOf(error)}` }
  }
}

/** Draws the sidebar's pane: the tab bar with the tab the person is on, or the full view they opened. One that cannot be drawn says why, between the tab bar and the keys, so that the others stay in reach. */
async function drawPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const { placement, isFocused: hasKeyboard } = e.props
  const elements = $.ui.resolve(e)
  const { Box } = elements

  noteDrawn(placement)

  const { place, problem } = await placeOf($, placement)
  const { seat, tab } = place
  const title = await titleOf($, e)
  const bar = seat === 'dock' ? tabBar(elements, { tab, counts: tabCounts(), hasKeyboard, title }, to => press($, 'dock', to)) : null
  const keys = viewKeys($, place, hasKeyboard)
  const drawn = problem === null
    ? await drawView($, e, place, bar).catch((error: unknown) =>
      drawFailed(elements, bar, `${seat === 'dock' ? TAB_NAMES[tab] : 'This view'} could not be drawn: ${messageOf(error)}`, keys),
    )
    : drawFailed(elements, bar, problem, keys)

  keepEnded($)

  return seat === 'dock' ? drawn : <Box flexDirection="column">{title}{drawn}</Box>
}

/** Draws the one pane of the sidebar. */
export function registerPane(on: On) {
  on('ui.render', { component: 'Pane', requestId: WORK_PANE }, drawPane)
}
