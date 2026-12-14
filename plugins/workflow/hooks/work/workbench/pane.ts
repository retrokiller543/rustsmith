import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf } from '../errors'
import { reviewView } from '../findings/pane'
import { isSourceShown } from '../inbox/focus'
import { finishedView, readScene, viewKeys } from '../inbox/pane'
import { workView, actionsOn as workActions } from '../items/pane'
import type { Place } from '../panes'
import { actionsOn as tasksActions, tasksView } from '../tasks/pane'
import type { Shown } from '../view/inbox-card'
import { type Needs, type WorkbenchActions, type WorkbenchView, drawTooNarrow, drawWorkbench, layoutOf } from '../view/workbench'

/** What Needs you shows in the Workbench, read now: its cards at the width of their column, and the open one with its view. Needs you that cannot be read, for whatever reason, is told in its column and stops no other. */
async function needsOf($: EngineInterface, e: RenderInput<'Pane'>, width: number): Promise<{ needs: Needs; opened?: Shown }> {
  try {
    const scene = await readScene($, 'workbench', { columns: width, bodyRows: e.props.scroll.bodyRows })
    const { opened, actions } = scene
    const isSource = opened !== undefined && (await isSourceShown($, opened.card))
    const { view, stored } = await finishedView($, e, scene, isSource)

    return { needs: { kind: 'read', view, look: opened === undefined ? null : { isSource, stored }, actions }, opened }
  } catch (error) {
    return { needs: { kind: 'unread', reason: messageOf(error) } }
  }
}

/** Draws the Workbench: the tabs of Work, Tasks and Review and Needs you side by side, each from its own drawing at the width of its column. A pane too narrow for columns draws only what it needs and the way back to the docked tab. */
export async function drawWorkbenchPane($: EngineInterface, e: RenderInput<'Pane'>, place: Place): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard } = e.props
  const elements = $.ui.resolve(e)
  const layout = layoutOf(columns)

  if (layout.kind === 'narrow') return drawTooNarrow(elements, columns, viewKeys($, place, hasKeyboard))

  const width = layout.widths.at(-1) ?? columns
  const { needs, opened } = await needsOf($, e, width)
  const reviewed = await reviewView($, { elements, surface: e.surface, columns: layout.kind === 'two' ? (layout.widths[0] ?? columns) : (layout.widths[1] ?? columns), isBeside: true })
  const view: WorkbenchView = { columns, work: await workView($, 0), tasks: await tasksView($), review: reviewed.view, needs }
  const actions: WorkbenchActions = { work: workActions($), tasks: tasksActions($), review: reviewed.actions }

  return drawWorkbench(elements, view, layout, actions, viewKeys($, place, hasKeyboard, opened))
}
