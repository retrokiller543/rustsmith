import { type Mounted, texts } from './session-kit'

/** A row as drawn: its mark, title and word, found by the unit's ID, after the last text `after` when one is given. */
export async function row(ui: Mounted, id: string, after = ''): Promise<string> {
  const drawn = await texts(ui)
  const from = after === '' ? 0 : drawn.lastIndexOf(after)
  const at = drawn.findIndex((text, place) => place > from && (text === id || text.startsWith(`${id} `)))

  return at < 0 ? '' : [drawn[at - 1]?.trim(), drawn[at], drawn[at + 1]?.trim()].join(' ').trim()
}
