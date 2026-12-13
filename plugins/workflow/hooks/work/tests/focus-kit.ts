import type { EngineInterface, On } from 'claude-code'

import type { Question } from '../../../types'
import { registerFocusHooks } from '../inbox/focus'
import { questionKey } from '../inbox/collect'
import { slug } from '../view/inbox'

/** The mod's `ui.focus` hook as the engine calls it. */
type FocusHook = ($: EngineInterface, e: { requestId: string; element?: string }, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** A question of the Needs you tab, with no worktree. */
function open(id: string): Question {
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

/** The `ui.focus` hook the mod registers, which a test cannot raise through `$`, taken as it registers. */
function focusHook(): FocusHook {
  let hook: FocusHook | undefined
  const on = (event: string, _matcher: object, handler: FocusHook) => {
    if (event === 'ui.focus') hook = handler

    return { catch: () => undefined }
  }

  registerFocusHooks(on as unknown as On)

  return hook as FocusHook
}

/** The focus hook over an engine that holds the open questions numbered `numbers`, as it hands events on and writes the focus. */
export function focusSession(numbers: readonly string[] = ['Q1', 'Q2'], stored: Record<string, unknown> = {}) {
  const writes: unknown[] = []
  const handed: unknown[] = []
  const held: Record<string, unknown> = { questions: { next: 3, open: numbers.map(open) }, ...stored }
  const $ = {
    state: {
      get: async (ref: { key: string }) => ({ value: held[ref.key], version: 1 }),
      set: async (ref: { key: string }, value: unknown) => {
        if (ref.key === 'focus') writes.push(value)

        held[ref.key] = value

        return { isSet: true, version: 2 }
      },
    },
  } as unknown as EngineInterface
  const hook = focusHook()

  return {
    $,
    writes,
    handed,
    moveTo: (element?: string) => hook($, { requestId: 'workflow-inbox', element }, async e => void handed.push(e)),
  }
}
