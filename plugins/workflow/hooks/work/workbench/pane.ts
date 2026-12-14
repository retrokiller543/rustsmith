import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { messageOf } from '../errors'
import { reviewView } from '../findings/pane'
import { isSourceShown } from '../inbox/focus'
import { finishedView, readScene, textsAs, viewKeys } from '../inbox/pane'
import { workView, actionsOn as workActions } from '../items/pane'
import type { Place } from '../panes'
import { actionsOn as tasksActions, tasksView } from '../tasks/pane'
import type { Shown } from '../view/inbox-card'
import type { DrawnText, Drawing } from '../view/markdown'
import { type Needs, type WorkbenchActions, type WorkbenchView, cutText, drawTooNarrow, drawWorkbench, layoutOf } from '../view/workbench'
import { type LongText, ROOM, fitTexts, longTexts, roomOf, shortened } from './room'

/** What Needs you shows in the Workbench, read now: its cards at the width of their column, the open one with its view, and the stored texts that are drawn of it. Needs you that cannot be read, for whatever reason, is told in its column and stops no other. */
async function needsOf($: EngineInterface, e: RenderInput<'Pane'>, width: number): Promise<{ needs: Needs; opened?: Shown; wanted: readonly DrawnText[] }> {
  try {
    const scene = await readScene($, 'workbench', { columns: width, bodyRows: e.props.scroll.bodyRows })
    const { opened, actions } = scene
    const isSource = opened !== undefined && (await isSourceShown($, opened.card))
    const { view, stored, wanted } = await finishedView($, e, scene, isSource)

    return { needs: { kind: 'read', view, look: opened === undefined ? null : { isSource, stored }, actions }, opened, wanted }
  } catch (error) {
    return { needs: { kind: 'unread', reason: messageOf(error) }, wanted: [] }
  }
}

/** The long texts of Needs you and of Review, each drawn again as it was: that of an item as Markdown or as it is stored, and that of a finding as Markdown. */
function textsIn($: EngineInterface, drawing: Drawing, { needs, review }: WorkbenchView, ofNeeds: readonly DrawnText[], ofReview: readonly DrawnText[]): LongText[] {
  const again = (isSource: boolean) => async (text: DrawnText) => (await textsAs($, drawing, [text], isSource)).get(text.id)
  const cutFor = (home: string) => (drawn: RenderElement | undefined) => cutText(drawing.elements, drawn, home)
  const items = needs.kind === 'unread' ? [] : longTexts(needs.view.texts, ofNeeds, again(needs.look?.isSource ?? false), cutFor('The Reader'))

  return [...items, ...longTexts(review.texts, ofReview, again(false), cutFor('The Review tab'))]
}

/** The view with these texts in place of its own; Needs you is cut when its open item was, or when a text of it is among `cut`. */
function withTexts(view: WorkbenchView, texts: ReadonlyMap<string, RenderElement>, cut: ReadonlySet<string>): WorkbenchView {
  const { needs, review } = view
  const isCut = needs.kind === 'read' && (needs.view.isCut || [...needs.view.texts.keys()].some(id => cut.has(id)))

  return { ...view, review: { ...review, texts }, needs: needs.kind === 'unread' ? needs : { ...needs, view: { ...needs.view, texts, isCut } } }
}

/** The Workbench drawn by `draw` so that all of it is drawn, what sends the answers and the hints too, which come last. When it holds more than the engine draws, the lines of the cards are shortened and the long texts share what everything else leaves, each with the line that says it is cut. */
async function drawWithin(view: WorkbenchView, texts: readonly LongText[], draw: (view: WorkbenchView) => RenderElement): Promise<RenderElement> {
  const whole = draw(view)

  if (roomOf(whole) <= ROOM) return whole

  const short: WorkbenchView = view.needs.kind === 'unread' ? view : { ...view, needs: { ...view.needs, view: shortened(view.needs.view) } }
  const leftOut = new Map(texts.map(({ id, cut }) => [id, cut(undefined)]))
  const rest = roomOf(draw(withTexts(short, leftOut, new Set())))
  const fitting = await fitTexts(texts, ROOM - rest)

  return draw(withTexts(short, fitting.texts, fitting.cut))
}

/** Draws the Workbench: the tabs of Work, Tasks and Review and Needs you side by side, each from its own drawing at the width of its column. A pane too narrow for columns draws only what it needs and the way back to the docked tab. */
export async function drawWorkbenchPane($: EngineInterface, e: RenderInput<'Pane'>, place: Place): Promise<RenderElement> {
  const { bodyColumns: columns, isFocused: hasKeyboard } = e.props
  const elements = $.ui.resolve(e)
  const layout = layoutOf(columns)

  if (layout.kind === 'narrow') return drawTooNarrow(elements, columns, viewKeys($, place, hasKeyboard))

  const width = layout.widths.at(-1) ?? columns
  const { needs, opened, wanted } = await needsOf($, e, width)
  const reviewed = await reviewView($, { elements, surface: e.surface, columns: layout.kind === 'two' ? (layout.widths[0] ?? columns) : (layout.widths[1] ?? columns), isBeside: true })
  const view: WorkbenchView = { columns, work: await workView($, 0), tasks: await tasksView($), review: reviewed.view, needs }
  const actions: WorkbenchActions = { work: workActions($), tasks: tasksActions($), review: reviewed.actions }
  const texts = textsIn($, { surface: e.surface, elements }, view, wanted, reviewed.wanted)

  return drawWithin(view, texts, one => drawWorkbench(elements, one, layout, actions, viewKeys($, place, hasKeyboard, opened)))
}
