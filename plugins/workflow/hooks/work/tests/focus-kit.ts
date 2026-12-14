import type { Question } from '../../../types'
import { registerFocusHooks } from '../inbox/focus'
import { questionKey } from '../inbox/collect'
import type { ReadyPlan } from '../items/model'
import { WORK_PANE } from '../panes'
import { slug } from '../view/inbox'
import { captured, type EngineSetup, fakeEngine } from './engine-kit'
import { ROOT } from './fixtures'

/** Lets what a control started, which nothing waits for, come to its end. */
export async function settled() {
  for (let turn = 0; turn < 40; turn++) await Promise.resolve()
}

/** A plan that waits for its approval. */
export const READY: ReadyPlan = { repo: ROOT, slug: 'csv', digest: 'abc', title: 'CSV export', detail: '', text: '# CSV\n' }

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

/** The `ui.focus` hook the mod registers and the handler of its failures. */
export function focusHooks() {
  return captured<{ requestId: string; element?: string }>(registerFocusHooks, 'ui.focus')
}

/** The focus hook, with the Needs you tab drawn, over a fake engine that holds the open questions numbered `numbers`, with what that was asked, the focus it was given each time and the moves that were handed on. */
export function focusSession(numbers: readonly string[] = ['Q1', 'Q2'], stored: Record<string, unknown> = {}, refusals: Omit<EngineSetup, 'stored'> = {}) {
  const engine = fakeEngine({ ...refusals, stored: { tab: 'inbox', questions: { next: 3, open: numbers.map(open) }, ...stored } })
  const handed: unknown[] = []
  const { hook } = focusHooks()

  return {
    ...engine,
    handed,
    focused: () => engine.writes.filter(({ key }) => key === 'focus').map(({ value }) => value),
    moveTo: (element?: string) => hook(engine.$, { requestId: WORK_PANE, element }, async e => void handed.push(e)),
  }
}
