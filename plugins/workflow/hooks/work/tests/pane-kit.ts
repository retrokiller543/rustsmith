import type { PaneOpenArgs, UiOpenResult, UiPane } from 'claude-code'

/** The pane that has the keyboard, and whether it has the whole window. */
export type Seated = { id: string; isFull: boolean }

/** The reasons a fake engine places no pane that asks for the whole window, and none that asks for no seat; undefined where it does. */
export type Refusals = { full?: string; docked?: string }

/** What an engine holds of the mod's panes: those that are open with their titles, those it keeps open but does not draw, those behind another as a tab, and the one that has the keyboard. */
export type FakePanes = { titles: Map<string, string>; seated: Seated | null; open: (pane: PaneOpenArgs) => UiOpenResult; close: (id: string) => void; list: () => UiPane[] }

/** How many presses and commands are running. */
let asks = 0

/** Runs what a press or a command started, as an engine does: until its promise settles, an open is one the person asked for. */
export async function whileAsked<T>(work: () => Promise<T>): Promise<T> {
  asks += 1

  try {
    return await work()
  } finally {
    asks -= 1
  }
}

/**
 * The panes of a fake engine, which seats them as Claude Code 2.1.346 does: a pane that asks for the
 * whole window while another has the keyboard becomes a tab behind it that is not drawn, and is
 * answered as placed all the same, and one nobody asked for never gets it, only keeps it, and is
 * docked and answered as placed; one that asks for no seat with the keyboard is docked with it.
 */
export function fakePanes(refusals: () => Refusals, listed: readonly string[] = []): FakePanes {
  const undrawn = new Set<string>()
  const panes: FakePanes = {
    titles: new Map(listed.map(id => [id, id])),
    seated: null,
    open: ({ id, title, focus, placement }) => {
      const wantsFull = placement === 'full'
      const isFull = wantsFull && (asks > 0 || (panes.seated?.id === id && panes.seated.isFull))
      const reason = wantsFull ? refusals().full : refusals().docked
      const isBehind = wantsFull && panes.seated !== null && panes.seated.id !== id

      panes.titles.set(id, title ?? id)

      if (reason !== undefined) {
        undrawn.add(id)

        return { isPlaced: false, reason }
      }

      undrawn.delete(id)

      if (focus === true && !isBehind) panes.seated = { id, isFull }

      return { isPlaced: true }
    },
    close: id => {
      panes.titles.delete(id)
      undrawn.delete(id)

      if (panes.seated?.id === id) panes.seated = null
    },
    list: () =>
      [...panes.titles].map(([id, title]) => {
        const isFocused = panes.seated?.id === id

        return { id, title, isShown: isFocused || panes.seated === null, isFocused, isPlaced: !undrawn.has(id) }
      }),
  }

  return panes
}
