import type { EngineInterface, On, PaneOpenArgs } from 'claude-code'

import { fakePanes } from './pane-kit'

/** A hook of the mod, or the handler of its failures, as the engine calls it on an event `E`. */
type Hook<E> = ($: EngineInterface, e: E, next: (e: unknown) => Promise<unknown>) => Promise<unknown>

/** A hook the mod registered, and the handler of its failures. */
export type Captured<E> = { hook: Hook<E>; failed: Hook<unknown> }

/** A hook as it was registered: its event, the tool its matcher names when it names one, the hook and the handler of its failures. */
type Recorded = { event: string; tool: unknown; hook: unknown; failed: Hook<unknown> }

/** What the engine says of a hook it stopped, which has no message of its own, as the person is told it. */
export const STOPPED = 'it took too long'

/** What the `next` of `failedNext` answers. */
export const WENT_ON = 'the call went on'

/** The ways a hook fails: what happened, the message the engine has for it, and the cause the person is told. */
export const FAILURES = [['that failed', 'worker ended', 'worker ended'], ['the engine stopped', undefined, STOPPED]] as const

/** What a fake engine holds and refuses: its state and why that cannot be read or written, the panes it lists, why it places no full view and no docked pane, why a close fails, and why it does not scroll. */
export type EngineSetup = { stored?: Record<string, unknown>; brokenState?: string; brokenWrite?: string; listed?: readonly string[]; unplaced?: string; undocked?: string; brokenClose?: string; unscrolled?: string }

/** The hooks `register` registers, in order, with the handlers of their failures, which a test cannot raise through `$`. */
export function recorded(register: (on: On) => void): Recorded[] {
  const found: Recorded[] = []
  const unhandled = async () => Promise.reject(new Error('this hook has no handler of its failures'))
  const on = (event: string, ...rest: unknown[]) => {
    const { tool } = (rest.length > 1 ? rest[0] : {}) as { tool?: unknown }
    const one: Recorded = { event, tool, hook: rest.at(-1), failed: unhandled }

    found.push(one)

    return { catch: (failed: Hook<unknown>) => void (one.failed = failed) }
  }

  register(on as unknown as On)

  return found
}

/** The first hook `register` registers for an event, and for `tool` when that is given. */
export function captured<E>(register: (on: On) => void, event: string, tool?: string): Captured<E> {
  const found = recorded(register).find(one => one.event === event && (tool === undefined || one.tool === tool))

  if (found === undefined) throw new Error(`no hook is registered for ${event} ${tool ?? ''}`)

  return { hook: found.hook as Hook<E>, failed: found.failed }
}

/** The `next` a handler of failures gets: it keeps in `handed` what it is called with, answers `WENT_ON`, and says why the hook failed, a timeout when there is no message, and whether that had gone on. */
export function failedNext(handed: unknown[], message: string | undefined, called: boolean) {
  return Object.assign(async (e: unknown) => (handed.push(e), WENT_ON), { error: { kind: message === undefined ? 'timeout' : 'throw', message, budget: 1 }, called })
}

/** An engine as `setup` says, with the panes it holds and what it was asked: the state written, the panes opened and closed, the ring moved, the scrolls and the toasts. What is drawn with it draws as nothing. The test engine does none of these for a mod. */
export function fakeEngine({ stored = {}, brokenState, brokenWrite, listed = ['workflow-work'], unplaced, undocked, brokenClose, unscrolled }: EngineSetup = {}) {
  const held: Record<string, unknown> = { questions: { next: 1, open: [] }, ...stored }
  const writes: { key: string; value: unknown }[] = []
  const opens: PaneOpenArgs[] = []
  const closes: string[] = []
  const rings: string[] = []
  const scrolls: unknown[] = []
  const toasts: string[] = []
  const panes = fakePanes(() => ({ full: unplaced, docked: undocked }), listed)
  const $ = {
    state: {
      get: async (ref: { key: string }) => {
        if (brokenState !== undefined) throw new Error(brokenState)

        return { value: held[ref.key], version: 1 }
      },
      set: async (ref: { key: string }, value: unknown) => {
        if (brokenWrite !== undefined) throw new Error(brokenWrite)

        writes.push({ key: ref.key, value })
        held[ref.key] = value

        return { isSet: true, version: 2 }
      },
    },
    ui: {
      invalidate: () => undefined,
      resolve: () => new Proxy({}, { get: () => () => null }),
      focus: async ({ key }: { key: string }) => void rings.push(key),
      scroll: async (move: unknown) => {
        scrolls.push(move)

        return unscrolled === undefined ? {} : { deny: unscrolled }
      },
      open: async (pane: PaneOpenArgs) => {
        opens.push(pane)

        return panes.open(pane)
      },
      close: async ({ id }: { id: string }) => {
        closes.push(id)

        if (brokenClose !== undefined) throw new Error(brokenClose)

        panes.close(id)
      },
      panes: async () => panes.list(),
      toast: (text: string) => void toasts.push(text),
    },
  } as unknown as EngineInterface

  return { $, held, panes, writes, opens, closes, rings, scrolls, toasts }
}
