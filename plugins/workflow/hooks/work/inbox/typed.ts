import type { EngineInterface } from 'claude-code'

import { repaint } from '../state'
import { type FieldRoom, rowsFor } from '../view/field-rows'

/** What is typed in the answer field of a card and not kept yet. The engine holds the text of the field itself; this copy only says how tall the field is drawn. */
type Typed = { card: string; text: string }

let typed: Typed | null = null

/** What is typed in the answer field of a card; nothing for any card but the last one typed in. */
export function typedIn(card: string): string {
  return typed?.card === card ? typed.text : ''
}

/** Notes what is typed in the answer field of a card, drawn in `room`, and redraws the pane only when the field needs another number of rows. */
export function noteTyped($: EngineInterface, card: string, text: string, room: FieldRoom) {
  const before = rowsFor(typedIn(card), room)

  typed = { card, text }

  if (rowsFor(text, room) !== before) repaint($)
}

/** Forgets what was typed in a card, whose answer was kept, so that its field is drawn at its fewest rows again. */
export function forgetTyped($: EngineInterface, card: string) {
  if (typedIn(card) === '') return

  typed = null
  repaint($)
}

/** Forgets what was typed in any card but this one, which is opened: the field of the other goes with its card. The caller draws the pane again. */
export function keepTypedOf(card: string) {
  if (typed?.card !== card) typed = null
}
