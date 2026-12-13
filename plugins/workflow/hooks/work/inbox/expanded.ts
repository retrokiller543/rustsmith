import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

export const EMPTY_EXPANDED: string[] = []
const expanded = atom({ plugin: 'workflow', key: 'expanded' } as const, EMPTY_EXPANDED)

/** The keys of the cards that are unfolded now. */
export async function readExpanded($: EngineInterface): Promise<string[]> {
  return await read($, expanded)
}

/** The keys with `key` added, or taken out when it is there. */
export function toggled(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter(one => one !== key) : [...keys, key]
}

/** Unfolds a card, or folds it again. */
export async function toggleExpanded($: EngineInterface, key: string) {
  await update($, expanded, current => toggled(current, key))
}

/** Unfolds a card, which stays unfolded when it is already. */
export async function unfold($: EngineInterface, key: string) {
  await update($, expanded, current => (current.includes(key) ? current : [...current, key]))
}

/** Unfolds only `key` among the cards `among`: the others of them fold, and what is unfolded elsewhere stays. */
export async function keepOnly($: EngineInterface, key: string, among: readonly string[]) {
  await update($, expanded, current => [...current.filter(one => !among.includes(one)), key])
}

/** What of the Needs you cards is unfolded: their keys, and by key the part a long text was turned to. */
export type Unfolded = { open: readonly string[]; parts: Readonly<Record<string, number>> }

const parts = atom({ plugin: 'workflow', key: 'parts' } as const, {} as Record<string, number>)

export async function readUnfolded($: EngineInterface): Promise<Unfolded> {
  return { open: await readExpanded($), parts: await read($, parts) }
}

/** Turns the text of a card to another part. */
export async function turnTo($: EngineInterface, key: string, part: number) {
  await update($, parts, current => ({ ...current, [key]: part }))
}
