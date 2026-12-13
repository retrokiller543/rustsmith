import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

export const EMPTY_EXPANDED: string[] = []
const expanded = atom({ plugin: 'workflow', key: 'expanded' } as const, EMPTY_EXPANDED)

/** The keys of the items that are unfolded now. */
export async function readExpanded($: EngineInterface): Promise<string[]> {
  return await read($, expanded)
}

/** Unfolds an item's context, or folds it again. */
export async function toggleExpanded($: EngineInterface, key: string) {
  await update($, expanded, current => (current.includes(key) ? current.filter(one => one !== key) : [...current, key]))
}

/** What of the Needs you items is unfolded: their keys, and by key the part a long plan's text was turned to. */
export type Unfolded = { open: readonly string[]; parts: Readonly<Record<string, number>> }

const parts = atom({ plugin: 'workflow', key: 'parts' } as const, {} as Record<string, number>)

export async function readUnfolded($: EngineInterface): Promise<Unfolded> {
  return { open: await readExpanded($), parts: await read($, parts) }
}

/** Turns a plan's text to another part. */
export async function turnTo($: EngineInterface, key: string, part: number) {
  await update($, parts, current => ({ ...current, [key]: part }))
}
