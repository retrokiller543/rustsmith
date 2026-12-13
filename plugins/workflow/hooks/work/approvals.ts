const REMEMBERED = 20

/** What a tool call showed the person, by `tool_use_id`, so that a call runs only as it was shown. */
export type Approvals = {
  remember: (id: string, snapshot: string) => void
  take: (id: string | undefined) => string | null
}

/** A new book of shown calls; the oldest of more than 20 is dropped, and a call is taken once. */
export function approvals(): Approvals {
  const shown = new Map<string, string>()

  return {
    remember: (id, snapshot) => {
      shown.set(id, snapshot)

      for (const oldest of shown.keys()) {
        if (shown.size <= REMEMBERED) break

        shown.delete(oldest)
      }
    },
    take: id => {
      const snapshot = id === undefined ? null : (shown.get(id) ?? null)

      if (id !== undefined) shown.delete(id)

      return snapshot
    },
  }
}
