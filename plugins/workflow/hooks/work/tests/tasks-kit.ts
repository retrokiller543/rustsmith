import { branchOf, parsePlan } from '../plan'
import { briefFor } from '../tasks/brief'
import { board } from '../state'
import { BRANCH, fakeHost, lines, TREE, WORKTREE_COMMANDS, type Host, type TestEngine, type TestOn } from './fixtures'
import { startSession } from './session-kit'

export const RUN = 'mcp__workflow__run_tasks'
export const DONE = 'mcp__workflow__task_done'
export const PLAN_PATH = `${TREE}/docs/plans/p/plan.md`
export const WAVE_NOTE = "Their reports arrive as background agents' reports do. Verify each unit, tick it with task_done, then call run_tasks again for the next wave."
export const PLAN = [
  '# P',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '## Tasks',
  '',
  '- [x] **T1 — Base** — done when: x',
  '- [ ] **T2 — Parse** — tier: junior; depends on: T1; files: `a.ts`; done when: y',
  '- [ ] **T3 — Wide** — tier: senior; files: `src/a.ts`; done when: z',
  '- [ ] **T4 — Show** — done when: w',
  '  - [ ] **T4.1 — Panel** — files: `c.ts`; done when: v',
  '- [ ] **Review** — `workflow:review` passes',
].join('\n')
export const WAVES = lines(
  '# P',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — One** — files: `a.ts`; done when: x',
  '- [ ] **T2 — Two** — files: `b.ts`; done when: y',
  '- [ ] **T3 — Three** — files: `src/a.ts`; done when: z',
)
export const STUCK = [`Nothing to start in ${PLAN_PATH}.`, 'Held back (files overlap a unit being built): T3', WAVE_NOTE].join('\n')

/** A fake host that holds the plan as a file and as a plan of the worktree, with `extra` set on top. */
export async function begin($: TestEngine, on: TestOn, extra: Partial<Host> = {}, text = PLAN) {
  const trace = fakeHost(on, { commands: WORKTREE_COMMANDS, plans: { p: text }, files: { [PLAN_PATH]: text }, ...extra })

  board.runs.clear()
  await startSession($)

  return trace
}

/** The brief `run_tasks` gives the agent of one unit of `PLAN`. */
export function unitBrief(id: string, parent: string | null = null) {
  const tasks = parsePlan('p', PLAN).tasks
  const unit = tasks.find(task => task.id === id)

  if (unit === undefined) throw new Error(`no ${id} in the test plan`)

  return briefFor({ planPath: PLAN_PATH, worktree: TREE, branch: branchOf(PLAN), unit, parent: tasks.find(task => task.id === parent) ?? null, notes: null })
}

/** A plan text with the lines of these tasks ticked. */
export function ticked(plan: string, ...ids: string[]) {
  return ids.reduce((text, id) => text.replace(`- [ ] **${id} `, `- [x] **${id} `), plan)
}

/** The descriptions of the agents a run started, in order. */
export function descriptions(trace: { spawns: { description: string }[] }) {
  return trace.spawns.map(spawn => spawn.description)
}
