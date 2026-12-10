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
