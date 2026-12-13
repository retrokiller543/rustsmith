import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf, orTell } from '../errors'
import { reviewView } from '../findings/pane'
import { isSourceShown } from '../inbox/focus'
import { finishedView, readScene } from '../inbox/pane'
import { workView, actionsOn as workActions } from '../items/pane'
import { INBOX_PANE, WORKBENCH_PANE } from '../panes'
import { backToDock } from '../seats'
import { actionsOn as tasksActions, tasksView } from '../tasks/pane'
import { type Needs, type Wide, type WorkbenchActions, type WorkbenchView, drawTooNarrow, drawWorkbench, layoutOf } from '../view/workbench'

/** What Needs you shows in the Workbench, read now: its cards at the width of their column, and the open one with its view. Needs you that cannot be read, for whatever reason, is told in its column and stops no other. */
async function needsOf($: EngineInterface, e: RenderInput<'Pane'>, width: number): Promise<Needs> {
  try {
    const scene = await readScene($, WORKBENCH_PANE, { columns: width, hasKeyboard: e.props.isFocused, canSeatFull: true })
    const isSource = scene.opened !== undefined && (await isSourceShown($, scene.opened.card))
    const { view, stored } = await finishedView($, e, scene, isSource)

    return { kind: 'read', view, look: scene.opened === undefined ? null : { isSource, stored }, actions: scene.actions }
  } catch (error) {
    return { kind: 'unread', reason: messageOf(error) }
  }
}

/** Draws the Workbench: the tabs of Work, Tasks and Review and Needs you side by side, each from its own drawing at the width of its column. A pane too narrow for columns draws only what it needs and the way back to the docked tab. */
export async function drawWorkbenchPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard } = e.props
  const elements = $.ui.resolve(e)
  const layout = layoutOf(columns)
  const dock = () => void orTell($, 'The tab could not be shown', backToDock($, 'workbench'))

  if (layout.kind === 'narrow') return drawTooNarrow(elements, columns, dock)

  const width = layout.widths.at(-1) ?? columns
  const needs = await needsOf($, e, width)
  const reviewed = await reviewView($, { elements, surface: e.surface, columns: layout.kind === 'two' ? (layout.widths[0] ?? columns) : (layout.widths[1] ?? columns), isBeside: true })
  const view: WorkbenchView = { columns, hasKeyboard, work: await workView($, 0), tasks: await tasksView($), review: reviewed.view, needs }
  const actions: WorkbenchActions = { work: workActions($), tasks: tasksActions($), review: reviewed.actions, dock }

  return drawWorkbench(elements, view, layout, actions)
}
