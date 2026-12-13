import type { EngineInterface, On } from 'claude-code'

import type { Question } from '../../../types'
import { registerFocusHooks } from '../inbox/focus'
import { questionKey } from '../inbox/collect'
import { slug } from '../view/inbox'

/** The mod's `ui.focus` hook as the engine calls it. */
type FocusHook = ($: EngineInterface, e: { requestId: string; element?: string }, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** The handler of that hook's failures, as the engine calls it. */
type FailedHook = ($: EngineInterface, e: unknown, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** Lets what a control started, which nothing waits for, come to its end. */
export async function settled() {
  for (let turn = 0; turn < 40; turn++) await Promise.resolve()
}

/** A question of the Needs you tab, with no worktree. */
export function open(id: string): Question {
  return { id, text: `${id}?`, context: '', worktree: null, options: [], answer: 'text', askedAt: 1 }
}

/** The key of the item of question `id`. */
export function keyOf(id: string): string {
  return questionKey(open(id))
}

/** The element id of the item of question `id`. */
export function idOf(id: string): string {
  return slug(keyOf(id))
}

/** The `ui.focus` hook the mod registers and the handler of its failures, which a test cannot raise through `$`, taken as they register. */
export function focusHooks(): { hook: FocusHook; failed: FailedHook } {
  const taken: { hook?: FocusHook; failed?: FailedHook } = {}
  const on = (event: string, _matcher: object, handler: FocusHook) => {
    if (event === 'ui.focus') taken.hook = handler

    return { catch: (failed: FailedHook) => void (taken.failed = failed) }
  }

  registerFocusHooks(on as unknown as On)

  return taken as { hook: FocusHook; failed: FailedHook }
}

/** What the engine of a focus test refuses: the reason it opens no pane, the reason it does not scroll, and why the state cannot be read. */
export type Refusals = { unplaced?: string; unscrolled?: string; brokenState?: string }

/** The focus hook over an engine that holds the open questions numbered `numbers`, as it hands events on, writes the state, moves the ring, scrolls, opens panes and tells the person, which the test engine does not do for a mod. */
export function focusSession(numbers: readonly string[] = ['Q1', 'Q2'], stored: Record<string, unknown> = {}, { unplaced, unscrolled, brokenState }: Refusals = {}) {
  const writes: unknown[] = []
  const handed: unknown[] = []
  const rings: string[] = []
  const scrolls: unknown[] = []
  const opens: unknown[] = []
  const toasts: string[] = []
  const held: Record<string, unknown> = { questions: { next: 3, open: numbers.map(open) }, ...stored }
  const $ = {
    state: {
      get: async (ref: { key: string }) => {
        if (brokenState !== undefined) throw new Error(brokenState)

        return { value: held[ref.key], version: 1 }
      },
      set: async (ref: { key: string }, value: unknown) => {
        if (ref.key === 'focus') writes.push(value)

        held[ref.key] = value

        return { isSet: true, version: 2 }
      },
    },
    ui: {
      focus: async ({ key }: { key: string }) => void rings.push(key),
      scroll: async (move: unknown) => {
        scrolls.push(move)

        return unscrolled === undefined ? {} : { deny: unscrolled }
      },
      open: async (pane: { id: string; placement?: string }) => {
        opens.push(pane.id)

        return unplaced === undefined || pane.placement !== 'full' ? { isPlaced: true } : { isPlaced: false, reason: unplaced }
      },
      close: async () => undefined,
      panes: async () => [],
      toast: (text: string) => void toasts.push(text),
    },
  } as unknown as EngineInterface
  const { hook } = focusHooks()

  return {
    $,
    writes,
    handed,
    rings,
    scrolls,
    opens,
    toasts,
    held,
    moveTo: (element?: string, requestId = 'workflow-inbox') => hook($, { requestId, element }, async e => void handed.push(e)),
  }
}
