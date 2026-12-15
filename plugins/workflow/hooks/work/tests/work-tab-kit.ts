import type { ActItem, PlanItem, WorkItem } from '../items/model'
import { allMerged, BOTTOM, FOLDER, keptItems, unset, UPPER } from './items-kit'
import { NO_FORGE, REQUEST, ROOT, type Reply } from './fixtures'
import type { TestEngine, TestOn } from './fixtures'
import { gate, type Extra, REGISTERED, registeredPlan, start, tick, UPPER_FOLDER } from './registered-kit'
import { keptScope } from './scope-kit'
import { openTab, texts } from './session-kit'
import { TIP, tip } from './watch-kit'

/** An act of this session on a branch without a worktree. */
export const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix the typo', issues: ['#7'], base: 'main', branch: { name: 'fix/typo', tasks: [], worktree: null, pull: null }, handedOffAt: null }

/** An act of this session that is built on the bottom branch of the registered plan, with its worktree. */
export const BUILT_ACT: ActItem = { ...ACT, goal: 'ship the core', issues: [], branch: { name: BOTTOM, tasks: [], worktree: FOLDER, pull: null } }

/** The forge answers of a repository whose origin is on a host with no login, so its pull requests cannot be read. */
export const UNREADABLE = { ...NO_FORGE, 'git remote get-url origin': { stdout: 'git@code.example.org:acme/app.git\n' } }

/** A plan of another session. */
export const OTHER = unset({ session: 's2', slug: 'their-plan', draft: `${ROOT}/.tasks/drafts/their-plan/plan.md` })

/** The answers that let the watch read the threads of a pull request: its tip, its view and no threads. */
export const READ_THREADS = { [TIP]: tip('m1'), 'gh pr view': { stdout: JSON.stringify({ state: 'OPEN', isDraft: false, commit: 'abc', checks: ['SUCCESS'] }) }, 'gh api --hostname github.com --paginate --slurp repos/acme/app/': { stdout: '[[]]' } }

/** Attaches the session to the work with this id in the test repository, as if the person had pressed Attach before. */
export function attachedTo(on: TestOn, id: string) {
  keptScope(on, { kind: 'item', repo: ROOT, id })
}

/** The registered plan with every branch merged, as cleanup records it, and these worktrees left. */
export function mergedPlan(worktrees: { bottom: string | null; upper: string | null } = { bottom: FOLDER, upper: null }): PlanItem {
  return allMerged(registeredPlan(UPPER_FOLDER), branch => (branch.name === BOTTOM ? worktrees.bottom : branch.name === UPPER ? worktrees.upper : null))
}

/** The request file of a watch that follows the pull request of the bottom branch, and of the upper one when `count` is two. */
export function watching(count: 1 | 2): string {
  const pulls = [{ number: 12, branch: BOTTOM, worktree: FOLDER }, { number: 13, branch: UPPER, worktree: UPPER_FOLDER }]

  return JSON.stringify({ pulls: pulls.slice(0, count), handledThrough: 0, pending: [] })
}

/** The forge answers of a GitHub repository whose pull requests are `pulls`. */
export function forgeOf(pulls: object[]): Extra['commands'] {
  return { 'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' }, 'gh auth status': {}, 'gh pr list': { stdout: JSON.stringify(pulls) } }
}

/** A forge that can go down: `respond` answers the listing of pull requests with `no network` once `goDown` was called, and leaves every other command to the test. */
export function failingForge(): { respond: (line: string) => Reply | undefined; goDown: () => void } {
  let isDown = false

  return { respond: line => (isDown && line.startsWith('gh pr list') ? { exitCode: 1, stderr: 'no network' } : undefined), goDown: () => { isDown = true } }
}

/** A pull request of the bottom branch as `gh` lists it, with these fields changed. */
export function pull(over: Record<string, unknown> = {}): object {
  return { number: 12, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/12', branch: BOTTOM, commit: 'abc', comments: 0, checks: ['SUCCESS'], ...over }
}

/** A session that registered `items`, with the first two branches' worktrees known, whose bottom gate passed and whose forge lists `pulls`; what the host kept. */
export async function startWork($: TestEngine, on: TestOn, items: WorkItem[], pulls: object[] = [], extra: Extra = {}, copies: Parameters<typeof start>[4] = {}) {
  return start($, on, registeredPlan(UPPER_FOLDER), { gates: [gate(FOLDER, BOTTOM, 'pass')], store: keptItems(items, REGISTERED), commands: forgeOf(pulls), ...extra }, { bottom: tick(REGISTERED, 'T1', 'T3'), ...copies })
}

/** A session whose watch follows the two first branches of the registered plan, with `pulls` on the forge and T2 of the upper branch ticked. */
export async function startWatched($: TestEngine, on: TestOn, pulls: object[], item: WorkItem = registeredPlan(UPPER_FOLDER)) {
  return startWork($, on, [item], [], { commands: { ...forgeOf(pulls), ...READ_THREADS }, files: { [REQUEST]: watching(2) } }, { upper: tick(REGISTERED, 'T2') })
}

/** Every text the Work tab drew at this width, in order. */
export async function drawnAt($: TestEngine, columns: number): Promise<string[]> {
  const ui = await openTab($, 'work', columns)
  const drawn = await texts(ui)

  await ui.unmount()

  return drawn
}

export { tick }
