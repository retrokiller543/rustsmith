import type { EngineInterface, On, PaneOpenArgs } from 'claude-code'

/** A hook of the mod, or the handler of its failures, as the engine calls it on an event `E`. */
type Hook<E> = ($: EngineInterface, e: E, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** A hook the mod registered, and the handler of its failures. */
export type Captured<E> = { hook: Hook<E>; failed: Hook<unknown> }

/** What a fake engine holds and refuses: its state and why that cannot be read, the panes it lists, why it places no full seat, why a close fails, and why it does not scroll. */
export type EngineSetup = { stored?: Record<string, unknown>; brokenState?: string; listed?: readonly string[]; unplaced?: string; brokenClose?: string; unscrolled?: string }

/** The hook that `register` registers for an event, and the handler of its failures, which a test cannot raise through `$`, taken as they register. */
export function captured<E>(register: (on: On) => void, event: string): Captured<E> {
  const taken: Partial<Captured<E>> = {}
  const on = (name: string, ...rest: unknown[]) => {
    if (name !== event) return { catch: () => undefined }

    taken.hook = rest.at(-1) as Hook<E>

    return { catch: (failed: Hook<unknown>) => void (taken.failed = failed) }
  }

  register(on as unknown as On)

  return taken as Captured<E>
}

/** The `next` a handler of failures gets: it keeps in `handed` what it is called with, and says why the hook failed, a timeout when there is no message, and whether that had gone on. */
export function failedNext(handed: unknown[], message: string | undefined, called: boolean) {
  return Object.assign(async (e: unknown) => void handed.push(e), { error: { kind: message === undefined ? 'timeout' : 'throw', message, budget: 1 }, called })
}

/** An engine as `setup` says, with what it was asked: the state written, the panes opened and closed, the ring moved, the scrolls and the toasts. What is drawn with it draws as nothing. The test engine does none of these for a mod. */
export function fakeEngine({ stored = {}, brokenState, listed = ['workflow-inbox'], unplaced, brokenClose, unscrolled }: EngineSetup = {}) {
  const held: Record<string, unknown> = { questions: { next: 1, open: [] }, ...stored }
  const writes: { key: string; value: unknown }[] = []
  const opens: PaneOpenArgs[] = []
  const closes: string[] = []
  const rings: string[] = []
  const scrolls: unknown[] = []
  const toasts: string[] = []
  const $ = {
    state: {
      get: async (ref: { key: string }) => {
        if (brokenState !== undefined) throw new Error(brokenState)

        return { value: held[ref.key], version: 1 }
      },
      set: async (ref: { key: string }, value: unknown) => {
        writes.push({ key: ref.key, value })
        held[ref.key] = value

        return { isSet: true, version: 2 }
      },
    },
    ui: {
      resolve: () => new Proxy({}, { get: () => () => null }),
      focus: async ({ key }: { key: string }) => void rings.push(key),
      scroll: async (move: unknown) => {
        scrolls.push(move)

        return unscrolled === undefined ? {} : { deny: unscrolled }
      },
      open: async (pane: PaneOpenArgs) => {
        opens.push(pane)

        return unplaced === undefined || pane.placement !== 'full' ? { isPlaced: true } : { isPlaced: false, reason: unplaced }
      },
      close: async ({ id }: { id: string }) => {
        closes.push(id)

        if (brokenClose !== undefined) throw new Error(brokenClose)
      },
      panes: async () => listed.map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })),
      toast: (text: string) => void toasts.push(text),
    },
  } as unknown as EngineInterface

  return { $, held, writes, opens, closes, rings, scrolls, toasts }
}
