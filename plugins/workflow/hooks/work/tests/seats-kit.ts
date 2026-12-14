import { WORK_PANE } from '../panes'
import { registerSeatHooks } from '../seats'
import { captured, type EngineSetup, fakeEngine } from './engine-kit'

/** The `ui.close` hook the mod registers for its pane, and the handler of its failures. */
export function closeHooks() {
  return captured<{ id: string; origin: { kind: string } }>(registerSeatHooks, 'ui.close')
}

/** The `ui.close` hook of the pane over a fake engine, with what that was asked and the closes that were handed on; `closedBy` closes the pane. */
export function seatSession(setup: EngineSetup = {}) {
  const engine = fakeEngine(setup)
  const handed: unknown[] = []
  const { hook } = closeHooks()

  return { ...engine, handed, closedBy: (kind: string) => hook(engine.$, { id: WORK_PANE, origin: { kind } }, async e => void handed.push(e)) }
}
