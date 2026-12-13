import { PANE } from './fixtures'
import type { TestEngine } from './fixtures'
import { type openTab, runWork, texts } from './session-kit'

/** A mounted tab. */
export type Mounted = Awaited<ReturnType<typeof openTab>>

/** The Tasks tab mounted in a pane `columns` wide. */
export async function openAt($: TestEngine, columns: number): Promise<Mounted> {
  await runWork($, 'tasks')

  return $.ui.mount({ ...PANE, requestId: 'workflow-tasks', props: { ...PANE.props, title: 'tasks', bodyColumns: columns } })
}

/** A row as drawn: its mark, title and word, found by the unit's ID, after the last text `after` when one is given. */
export async function row(ui: Mounted, id: string, after = ''): Promise<string> {
  const drawn = await texts(ui)
  const from = after === '' ? 0 : drawn.lastIndexOf(after)
  const at = drawn.findIndex((text, place) => place > from && (text === id || text.startsWith(`${id} `)))

  return at < 0 ? '' : [drawn[at - 1]?.trim(), drawn[at], drawn[at + 1]?.trim()].join(' ').trim()
}
