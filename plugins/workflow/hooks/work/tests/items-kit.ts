import { itemsKey, parseItems } from '../items/registry'
import type { PlanItem, WorkBranch, WorkItem } from '../items/model'
import { reviewsKey } from '../items/review'
import { draftPath } from '../tasks/plan-path'
import { COMMON_DIR_REPLY, fakeHost, lines, NO_FORGE, ROOT, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { entry, LIST, listing, ORIGIN_HEAD, STRICT_ORIGIN_HEAD } from './git-kit'
import { sendPick } from './inbox-kit'
import { sha256, startSession } from './session-kit'

export const SLUG = '2026-12-12-export'
export const DRAFT = draftPath(ROOT, SLUG)
export const BOTTOM = 'feat/export-core'
export const UPPER = 'feat/export-ui'
export const FOLDER = `${ROOT}-worktrees/feat+export-core`
export const COPY = `${FOLDER}/docs/plans/${SLUG}/plan.md`
export const ADD_BOTTOM = `git worktree add -q --no-track -b ${BOTTOM} -- ${FOLDER} refs/remotes/origin/main`
/** The git command that commits the plan's copy in the bottom worktree. */
export const COMMIT = `git commit --only -m docs(plan): add the plan ${SLUG} -- docs/plans/${SLUG}/plan.md`
export const PLAN = lines(
  '# CSV export',
  '',
  `**Branch:** ${BOTTOM}`,
  '',
  '## Acceptance criteria',
  '',
  '- Each row ends in a newline',
  '',
  '## Stacks',
  '',
  '- **Stack 1**',
  `  1. \`${BOTTOM}\`: T1`,
  `  2. \`${UPPER}\`: T2`,
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — Writer** — done when: x',
  '- [ ] **T2 — Button** — done when: y',
  '- [ ] **Review** — passes',
  '',
)

/** Git as the tests need it: `main` is origin's default branch, no other branch exists, and a worktree can be added and committed in. */
export const GIT: Host['commands'] = {
  ...NO_FORGE,
  ...COMMON_DIR_REPLY,
  [ORIGIN_HEAD]: { stdout: 'refs/remotes/origin/main\n' },
  [STRICT_ORIGIN_HEAD]: { stdout: 'refs/remotes/origin/main\n' },
  'git rev-parse --verify --quiet refs/remotes/origin/main^{commit}': { stdout: 'abc\n' },
  'git rev-parse --verify --quiet refs/remotes/origin/main:docs/plans/': { exitCode: 1, stderr: '' },
  'git check-ref-format --branch': {},
  'git show-ref': { exitCode: 1 },
  [LIST]: { stdout: listing(entry(ROOT, 'main')) },
  'git worktree add': {},
  'git add': {},
  'git status --porcelain -- docs/plans': { stdout: 'A  plan.md\n' },
  'git commit': {},
}

/** A session at the base checkout, with the draft written as `PLAN`; what it ran and left behind. */
export async function begin($: TestEngine, on: TestOn, extra: Partial<Host> = {}): Promise<Trace & { calls: string[]; commands: Host['commands'] }> {
  const calls: string[] = []
  const commands = { ...GIT, ...extra.commands }
  const trace = fakeHost(on, { cwd: ROOT, commandsIn: { [FOLDER]: { 'git symbolic-ref HEAD': { stdout: `refs/heads/${BOTTOM}\n` } } }, ...extra, commands, files: { [DRAFT]: PLAN, ...extra.files } }, calls)

  await startSession($, ROOT)

  return { ...trace, calls, commands }
}

/** The commands that asked git to add a worktree or commit. */
export function changed(calls: readonly string[]): string[] {
  return calls.filter(line => line.startsWith('git worktree add') || line.startsWith('git commit'))
}

/** Calls the `work` tool; the text it answers, a refusal's reason too. */
export async function work($: TestEngine, action: string, input: Record<string, unknown> = {}): Promise<string> {
  const { result, text } = await $.tool.call({ tool: 'mcp__workflow__work', action, ...input })

  return typeof result === 'string' ? result : (text ?? '')
}

/** The key of the plan's item in Needs you, for a draft of this text. */
export async function readyKey(text = PLAN): Promise<string> {
  return `r:${ROOT}:${SLUG}:${await sha256(text)}`
}

/** Registers the plan and shows its draft to the person. */
export async function show($: TestEngine) {
  await work($, 'draft', { slug: SLUG })

  return work($, 'ready')
}

/** Answers the plan's item in the tab with the option at `index` (0 approves) and sends it. */
export async function answer($: TestEngine, index: number) {
  await sendPick($, await readyKey(), index)
}

/** The work items the registry holds. */
export function registered(trace: Trace): WorkItem[] {
  return parseItems(trace.store.get(itemsKey(ROOT)))
}

/** A plan of this session as the registry holds it, approved and set up unless told otherwise. */
export function planItem(extra: Partial<PlanItem> = {}): PlanItem {
  return {
    kind: 'plan',
    session: 's1',
    slug: SLUG,
    draft: DRAFT,
    issues: [],
    stacks: [
      {
        name: 'Stack 1',
        base: 'main',
        branches: [
          { name: BOTTOM, tasks: ['T1'], worktree: FOLDER, pull: null },
          { name: UPPER, tasks: ['T2'], worktree: null, pull: null },
        ],
      },
    ],
    approved: { digest: 'd', at: 'then' },
    handedOffAt: null,
    ...extra,
  }
}

/** A branch of no task, worktree or pull request, with these fields changed. */
export function bareBranch(name: string, change: Partial<WorkBranch> = {}): WorkBranch {
  return { name, tasks: [], worktree: null, pull: null, ...change }
}

/** `count` bare branches named `<prefix>/<number>`. */
export function bareBranches(count: number, prefix: string): WorkBranch[] {
  return Array.from({ length: count }, (_, at) => bareBranch(`${prefix}/${at}`))
}

/** A plan of this session whose one stack holds these branches. */
export function planOf(slug: string, branches: WorkBranch[]): PlanItem {
  return planItem({ slug, stacks: [{ name: 'Stack 1', base: 'main', branches }] })
}

/** The commit that merged the branches of a plan, as cleanup records it. */
export const MERGED = 'abc'

/** The plan with every branch merged, as cleanup records it; `worktreeOf` says the worktree each keeps, the one it had when left out. */
export function allMerged(plan: PlanItem, worktreeOf: (branch: WorkBranch) => string | null = branch => branch.worktree): PlanItem {
  return { ...plan, stacks: plan.stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => ({ ...branch, merged: MERGED, worktree: worktreeOf(branch) })) })) }
}

/** The plan of this session, approved, with no worktree yet. */
export function unset(extra: Partial<PlanItem> = {}): PlanItem {
  return planItem({ stacks: planItem().stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => ({ ...branch, worktree: null })) })), ...extra })
}

/** The mod's store holding these items, with the text the person approved for `SLUG`; null leaves that out. */
export function keptItems(items: readonly WorkItem[], approved: string | null = PLAN): Record<string, unknown> {
  const reviews = approved === null ? [] : [{ slug: SLUG, digest: 'd', text: approved, stacks: planItem().stacks, answer: null, isWithdrawn: false }]

  return { [itemsKey(ROOT)]: { version: 1, items }, [reviewsKey(ROOT)]: { version: 1, reviews } }
}

/** Writes a file through the Write tool; the refusal, or '' when it went through. */
export async function put($: TestEngine, path: string, content: string): Promise<string> {
  const { deny } = await $.tool.call({ tool: 'Write', file_path: path, content })

  return deny ?? ''
}
