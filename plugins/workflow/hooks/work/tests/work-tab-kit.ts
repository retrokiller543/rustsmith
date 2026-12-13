import type { WorkItem } from '../items/model'
import { BOTTOM, FOLDER, keptItems } from './items-kit'
import { PANE } from './fixtures'
import type { TestEngine, TestOn } from './fixtures'
import { gate, type Extra, REGISTERED, registeredPlan, start, tick, UPPER_FOLDER } from './registered-kit'
import { runWork, texts } from './session-kit'

/** The forge answers of a GitHub repository whose pull requests are `pulls`. */
export function forgeOf(pulls: object[]): Extra['commands'] {
  return { 'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' }, 'gh auth status': {}, 'gh pr list': { stdout: JSON.stringify(pulls) } }
}

/** A pull request of the bottom branch as `gh` lists it, with these fields changed. */
export function pull(over: Record<string, unknown> = {}): object {
  return { number: 12, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/12', branch: BOTTOM, commit: 'abc', comments: 0, checks: ['SUCCESS'], ...over }
}

/** A session that registered `items`, with the first two branches' worktrees known, whose bottom gate passed and whose forge lists `pulls`; what the host kept. */
export async function startWork($: TestEngine, on: TestOn, items: WorkItem[], pulls: object[] = [], extra: Extra = {}, copies: Parameters<typeof start>[4] = {}) {
  return start($, on, registeredPlan(UPPER_FOLDER), { gates: [gate(FOLDER, BOTTOM, 'pass')], store: keptItems(items, REGISTERED), commands: forgeOf(pulls), ...extra }, { bottom: tick(REGISTERED, 'T1', 'T3'), ...copies })
}

/** The Work tab mounted in a pane `columns` wide. */
export async function openWork($: TestEngine, columns: number) {
  await runWork($, 'work')

  return $.ui.mount({ ...PANE, requestId: 'workflow-work', props: { ...PANE.props, title: 'work', bodyColumns: columns } })
}

/** Every text the Work tab drew at this width, in order. */
export async function drawnAt($: TestEngine, columns: number): Promise<string[]> {
  const ui = await openWork($, columns)
  const drawn = await texts(ui)

  await ui.unmount()

  return drawn
}

export { tick }
