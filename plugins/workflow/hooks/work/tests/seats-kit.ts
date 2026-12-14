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

/** What the mod asks the engine for to dock the pane with the keyboard, tall enough for a card where it stands above the prompt. */
export const DOCKS = { id: WORK_PANE, title: 'Work', focus: true, rows: 24 }

/** What it asks for to open each full view. */
export const OPENS = {
  reader: { id: WORK_PANE, title: 'Needs you', focus: true, placement: 'full', closeOnEscape: true },
  workbench: { id: WORK_PANE, title: 'Workbench', focus: true, placement: 'full', closeOnEscape: true },
} as const
