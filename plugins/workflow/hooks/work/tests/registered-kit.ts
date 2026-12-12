import { GATE_RECORD, gateDigestsKey } from '../gate/digest'
import type { PlanItem } from '../items/model'
import { recordsDir } from '../record-files'
import type { GateState } from '../records'
import { lines, ROOT, type Host, type TestEngine, type TestOn } from './fixtures'
import { begin, BOTTOM, COPY, DRAFT, FOLDER, keptItems, planItem, SLUG, UPPER } from './items-kit'
import { sha256 } from './session-kit'

export const UPPER_FOLDER = `${ROOT}-worktrees/feat+export-ui`
export const UPPER_COPY = `${UPPER_FOLDER}/docs/plans/${SLUG}/plan.md`
export const DOCS = 'feat/export-docs'
/** The git command that looks for the plan on the remote-tracking branch of main. */
export const MERGED_SPEC = `git rev-parse --verify --quiet refs/remotes/origin/main:docs/plans/${SLUG}/plan.md`
export const RUN = 'mcp__workflow__run_tasks'
export const DONE = 'mcp__workflow__task_done'
export const REGISTERED = lines(
  '# CSV export',
  '',
  `**Branch:** ${BOTTOM}`,
  '',
  '## Stacks',
  '',
  '- **Stack 1**',
  `  1. \`${BOTTOM}\`: T1, T3`,
  `  2. \`${UPPER}\`: T2`,
  '- **Stack 2**',
  `  1. \`${DOCS}\`: T5`,
  '- **No branch**: T4',
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — Writer** — tier: junior; files: `a.ts`; done when: x',
  '- [ ] **T3 — Escape** — tier: junior; depends on: T1; files: `b.ts`; done when: x',
  '- [ ] **T2 — Button** — tier: junior; depends on: T1; files: `c.ts`; done when: y',
  '- [ ] **T5 — Docs** — tier: junior; files: `d.md`; done when: z',
  '- [ ] **T4 — Probe** — done when: w',
  '- [ ] **Review** — passes',
  '',
)

/** The plan as the registry holds it: both branches of the first stack, the second stack's branch, and no worktree beyond the bottom one unless `upper` is set. */
export function registeredPlan(upper: string | null = null): PlanItem {
  return planItem({
    stacks: [
      {
        name: 'Stack 1',
        base: 'main',
        branches: [
          { name: BOTTOM, tasks: ['T1', 'T3'], worktree: FOLDER, pull: null },
          { name: UPPER, tasks: ['T2'], worktree: upper, pull: null },
        ],
      },
      { name: 'Stack 2', base: 'main', branches: [{ name: DOCS, tasks: ['T5'], worktree: null, pull: null }] },
    ],
  })
}

/** A plan text with these tasks ticked. */
export function tick(text: string, ...ids: string[]): string {
  return ids.reduce((done, id) => done.replace(`- [ ] **${id} `, `- [x] **${id} `), text)
}

/** The `gate.json` of a branch's worktree: the state, with the fields `changes` overrides (a code gate at the worktree's commit and tree unless it says otherwise), and whether the gate tool wrote it, which is what the mod keeps the digest of; a file written by hand has none. */
export type GateSeed = { worktree: string; branch: string; state: GateState; changes?: Record<string, unknown>; isWritten?: boolean }

/** A gate the gate tool wrote. */
export function gate(worktree: string, branch: string, state: GateState, changes: Record<string, unknown> = {}): GateSeed {
  return { worktree, branch, state, changes }
}

/** What a test changes about the session: the gates its worktrees hold, and the text of the plan on `origin/main`, which is what git holds as merged. */
export type Extra = Partial<Host> & { gates?: GateSeed[]; merged?: string }

/** What `git worktree list --porcelain` answers: the base checkout and the worktrees of the two branches of the first stack, the bottom one with `bottom` checked out. */
export function listed(bottom = BOTTOM): string {
  return [ROOT, FOLDER, UPPER_FOLDER].map((path, at) => ['worktree ' + path, 'HEAD abc', `branch refs/heads/${['main', bottom, UPPER][at]}`, ''].join('\n')).join('\n')
}


/** The files, the digests the mod keeps, and the heads that make these gates what the gate tool wrote. */
async function gatesOf(seeds: readonly GateSeed[]): Promise<Pick<Host, 'files' | 'store' | 'heads'>> {
  const written = await Promise.all(
    seeds.map(async ({ worktree, branch, state, changes, isWritten }) => {
      const text = JSON.stringify({ version: 2, state, kind: 'code', rows: [], head: 'abc', fingerprint: await sha256(''), tree: null, ...changes })

      return { path: `${recordsDir(worktree, branch)}/gate.json`, text, entry: isWritten === false ? [] : [{ key: GATE_RECORD, branch, digest: await sha256(text) }] }
    }),
  )

  return {
    files: Object.fromEntries(written.map(({ path, text }) => [path, text])),
    store: { [gateDigestsKey(ROOT)]: { version: 1, gates: written.flatMap(({ entry }) => entry) } },
    heads: { [FOLDER]: 'abc', [UPPER_FOLDER]: 'abc' },
  }
}

/** A session at the base checkout whose registry holds `plan`, with the plan's copies as the test names them, the worktrees of its branches known to the board, and git as `begin` has it. A copy given as null is not written at all. */
export async function start($: TestEngine, on: TestOn, plan: PlanItem, extra: Extra = {}, copies: Partial<Record<'bottom' | 'upper' | 'draft', string | null>> = {}) {
  const { gates, merged, ...host } = extra
  const seeded = await gatesOf(gates ?? [])
  const written = { [DRAFT]: copies.draft, [COPY]: copies.bottom, [UPPER_COPY]: copies.upper }
  const texts = Object.entries(written).flatMap(([path, text]) => (text === null ? [] : [[path, text ?? REGISTERED] as const]))
  const files = { ...Object.fromEntries(texts), ...seeded.files, ...host.files }
  const head = (branch: string) => ({ 'git symbolic-ref HEAD': { stdout: `refs/heads/${branch}\n` } })
  const mergedAt: Host['commands'] = merged === undefined ? {} : { [MERGED_SPEC]: { stdout: 'blob1\n' }, 'git cat-file blob blob1': { stdout: merged } }
  const commands = { 'git worktree list --porcelain': { stdout: listed() }, 'git diff HEAD --binary': {}, 'git ls-files --others': {}, ...mergedAt, ...host.commands }

  return begin($, on, {
    engineRepo: null,
    dirs: { [FOLDER]: [], [UPPER_FOLDER]: [] },
    ...host,
    store: { ...keptItems([plan], REGISTERED), ...seeded.store, ...host.store },
    heads: { ...seeded.heads, ...host.heads },
    commandsIn: { [FOLDER]: head(BOTTOM), [UPPER_FOLDER]: head(UPPER), ...host.commandsIn },
    commands,
    files,
  })
}

/** The plan as the registry holds it, with the worktree of its bottom branch set to `worktree` (null when it is gone) and the upper branch's worktree set. */
export function withBottomWorktree(worktree: string | null): PlanItem {
  const plan = registeredPlan(UPPER_FOLDER)
  const [first, ...rest] = plan.stacks

  return { ...plan, stacks: first === undefined ? plan.stacks : [{ ...first, branches: first.branches.map(branch => (branch.name === BOTTOM ? { ...branch, worktree } : branch)) }, ...rest] }
}
