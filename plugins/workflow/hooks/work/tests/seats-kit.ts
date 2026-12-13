import type { EngineInterface, On } from 'claude-code'

import { registerSeatHooks } from '../seats'

/** The mod's `ui.close` hook as the engine calls it. */
type CloseHook = ($: EngineInterface, e: { id: string; origin: { kind: string } }, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** The `ui.close` hook the mod registers for the Reader, which a test cannot raise through `$`, taken as it registers. */
function closeHook(): CloseHook {
  let hook: CloseHook | undefined
  const on = (event: string, _matcher: object, handler: CloseHook) => {
    if (event === 'ui.close') hook = handler

    return { catch: () => undefined }
  }

  registerSeatHooks(on as unknown as On)

  return hook as CloseHook
}

/** What the engine of a seat test holds: the state, the panes it lists, why it places none of them, and why a close of one fails. */
export type SeatHost = { stored?: Record<string, unknown>; listed?: readonly string[]; unplaced?: string; brokenClose?: string }

/** The `ui.close` hook of the Reader over an engine that holds `stored` in its state, as `host` says, with what it wrote, opened, closed and told. */
export function seatSession({ stored = {}, listed = ['workflow-inbox'], unplaced, brokenClose }: SeatHost = {}) {
  const writes: { key: string; value: unknown }[] = []
  const opens: unknown[] = []
  const closes: string[] = []
  const toasts: string[] = []
  const handed: unknown[] = []
  const held: Record<string, unknown> = { questions: { next: 1, open: [] }, ...stored }
  const $ = {
    state: {
      get: async (ref: { key: string }) => ({ value: held[ref.key], version: 1 }),
      set: async (ref: { key: string }, value: unknown) => {
        writes.push({ key: ref.key, value })
        held[ref.key] = value

        return { isSet: true, version: 2 }
      },
    },
    ui: {
      open: async (pane: unknown) => {
        opens.push(pane)

        return unplaced === undefined ? { isPlaced: true } : { isPlaced: false, reason: unplaced }
      },
      close: async ({ id }: { id: string }) => {
        closes.push(id)

        if (brokenClose !== undefined) throw new Error(brokenClose)
      },
      panes: async () => listed.map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })),
      toast: (text: string) => void toasts.push(text),
    },
  } as unknown as EngineInterface
  const hook = closeHook()

  return { $, writes, opens, closes, toasts, handed, closedBy: (kind: string) => hook($, { id: 'workflow-reader', origin: { kind } }, async e => void handed.push(e)) }
}
