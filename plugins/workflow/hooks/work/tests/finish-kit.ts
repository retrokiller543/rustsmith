import type { EngineInterface } from 'claude-code'

import { answerOf } from '../items/review'
import { consentsKey } from '../items/consent'
import { itemStage } from '../items/facts'
import type { ActItem, PlanItem } from '../items/model'
import { itemsKey, parseItems } from '../items/registry'
import { boardItem } from '../items/progress'
import type { Stage } from '../items/stages'
import { refreshForge } from '../forge'
import { refreshLocal } from '../local'
import { recordsDir } from '../record-files'
import { HOME, replyFor, ROOT, type Reply, type TestEngine, type TestOn, type Trace } from './fixtures'
import { BOTTOM, FOLDER, GIT, PLAN, planItem, SLUG, UPPER } from './items-kit'
import { sendPick } from './inbox-kit'
import { gate, start, tick, UPPER_FOLDER, type Extra, type GateSeed } from './registered-kit'
import { TIP, tip } from './watch-kit'

export const CORE = 'a'.repeat(40)
export const UI = 'b'.repeat(40)
export const LATER = 'c'.repeat(40)
export const TICKED = tick(PLAN, 'T1', 'T2')
export const SESSIONS = `${HOME}/.claude/sessions`
const API = 'gh api --hostname github.com --paginate --slurp repos/team/app'
const NOT_FOUND: Reply = { exitCode: 1, stderr: '' }

/** One pull request of the simulated forge. `bots` is how many open threads a bot started, and `isUnlisted` says the list of the newest ones leaves it out, so only its number finds it. */
export type Pull = { number: number; state: 'OPEN' | 'MERGED' | 'CLOSED'; commit: string; checks?: string[]; isDraft?: boolean; mergeable?: string; bots?: number; isUnlisted?: boolean }

/** One worktree of the simulated repository; `dirty` are the lines `git status` prints for it, and `isGone` says someone deleted its folder, so only git's entry is left. */
export type Tree = { path: string; branch: string | null; dirty?: string[]; isLocked?: boolean; isGone?: boolean }

/** A repository and its forge that change as commands run: local branches with their commits, worktrees (the main one first), pull requests by branch, what git was asked to delete, the local commits git finds in no merged pull request but one that ends at the very commit it is compared with, and the commands that fail, by how their line starts, with what is printed. `others` holds the worlds of other repositories by their folder: a command run in one of them is answered by that world. `beforeRemoval` runs once, right before git removes a worktree. */
export type World = { heads: Record<string, string>; trees: Tree[]; pulls: Record<string, Pull>; deleted: string[]; unmerged: string[]; failing: Record<string, string>; beforeRemoval?: () => void; others?: Record<string, World> }

/** The world of a plan of two branches, each in its worktree with an open green pull request. */
export function world(extra: Partial<World> = {}): World {
  return {
    heads: { main: 'd'.repeat(40), [BOTTOM]: CORE, [UPPER]: UI },
    trees: [
      { path: ROOT, branch: 'main' },
      { path: FOLDER, branch: BOTTOM },
      { path: UPPER_FOLDER, branch: UPPER },
    ],
    pulls: { [BOTTOM]: { number: 11, state: 'OPEN', commit: CORE, checks: ['SUCCESS'] }, [UPPER]: { number: 12, state: 'OPEN', commit: UI, checks: ['SUCCESS'] } },
    deleted: [],
    unmerged: [],
    failing: {},
    ...extra,
  }
}

/** Merges the pull requests of these branches. */
export function merge(git: World, ...branches: string[]) {
  for (const branch of branches) git.pulls[branch] = { ...(git.pulls[branch] ?? { number: 1, commit: git.heads[branch] ?? '' }), state: 'MERGED' }
}

function listing(git: World, end: string): string {
  return git.trees
    .map(({ path, branch, isLocked }) => [`worktree ${path}`, `HEAD ${git.heads[branch ?? ''] ?? 'e'.repeat(40)}`, branch === null ? 'detached' : `branch refs/heads/${branch}`, ...(isLocked === true ? ['locked'] : [])])
    .map(fields => `${fields.join(end)}${end}${end}`)
    .join('')
}

function removeTree(git: World, path: string): Reply {
  const before = git.beforeRemoval

  git.beforeRemoval = undefined
  before?.()

  const tree = git.trees.find(one => one.path === path)

  if (tree === undefined) return { exitCode: 128, stderr: `fatal: '${path}' is not a working tree` }

  if ((tree.dirty ?? []).length > 0) return { exitCode: 128, stderr: `fatal: '${path}' contains modified or untracked files, use --force to delete it` }

  git.trees = git.trees.filter(one => one !== tree)
  git.deleted.push(`worktree ${path}`)

  return {}
}

function dropRef(git: World, ref: string, sha: string): Reply {
  const branch = ref.slice('refs/heads/'.length)

  if (git.heads[branch] !== sha) return { exitCode: 1, stderr: `error: cannot lock ref '${ref}': is at ${git.heads[branch]} but expected ${sha}` }

  delete git.heads[branch]
  git.deleted.push(`branch ${branch}`)

  return {}
}

/** What `gh` prints of a pull request. */
function viewOf(branch: string, { number, state, commit, checks = [], isDraft = false, mergeable = 'MERGEABLE' }: Pull) {
  return { number, state, isDraft, branch, commit, comments: 0, checks, url: `https://github.com/team/app/pull/${number}`, updatedAt: 'T1', base: 'main', baseCommit: 'm1', mergeable, named: [] }
}

/** The inline comments and review threads of a pull request with open bot threads. */
function postsOf(pull: Pull | undefined, isThreads: boolean): Reply {
  const ids = Array.from({ length: pull?.bots ?? 0 }, (_, at) => at + 1)
  const threads = ids.map(id => ({ id: `T${id}`, isResolved: false, comments: { nodes: [{ databaseId: id }] } }))
  const page = isThreads ? { data: { repository: { pullRequest: { reviewThreads: { nodes: threads } } } } } : ids.map(id => ({ id, body: 'look here', user: { login: 'lint[bot]', type: 'Bot' } }))

  return { stdout: JSON.stringify([page]) }
}

function forgeReply(git: World, line: string): Reply | undefined {
  const pulls = Object.entries(git.pulls)
  const numbered = (number: string | undefined) => pulls.find(([, pull]) => pull.number === Number(number))
  const viewed = numbered(/^gh pr view (\d+) /.exec(line)?.[1])
  const [, number] = /\/(?:issues|pulls)\/(\d+)\//.exec(line) ?? []

  if (line === 'git remote get-url origin') return { stdout: 'git@github.com:team/app.git\n' }

  if (line.startsWith('gh pr list')) return { stdout: JSON.stringify(pulls.filter(([, pull]) => pull.isUnlisted !== true).map(([branch, pull]) => viewOf(branch, pull))) }

  if (viewed !== undefined) return { stdout: JSON.stringify(viewOf(...viewed)) }

  if (line.startsWith(TIP)) return tip('m1')

  if (line.startsWith('gh api graphql')) return postsOf(numbered(/number=(\d+)/.exec(line)?.[1])?.[1], true)

  if (line.startsWith(API)) return line.includes('/pulls/') && line.endsWith('/comments') ? postsOf(numbered(number)?.[1], false) : { stdout: '[[]]' }

  return undefined
}

function gitReply(git: World, line: string, cwd: string): Reply | undefined {
  const here = git.trees.find(tree => tree.path === cwd)
  const [, branch] = /^git rev-parse --verify --quiet refs\/heads\/(\S+)$/.exec(line) ?? []
  const [, removed] = /^git -c status.showUntrackedFiles=all worktree remove -- (\S+)$/.exec(line) ?? []
  const [, ref, sha] = /^git update-ref --no-deref -d (\S+) (\S+)$/.exec(line) ?? []
  const [, made, path] = /^git worktree add -q --no-track -b (\S+) -- (\S+) /.exec(line) ?? []

  if (made !== undefined && path !== undefined) {
    git.heads[made] = git.heads.main ?? ''
    git.trees.push({ path, branch: made })

    return {}
  }

  if (line.startsWith('git fetch ')) return {}

  if (line.startsWith('git rev-list --cherry-mark --right-only ')) return { stdout: / (\w+)\.\.\.\1 /.test(line) ? '' : git.unmerged.map(commit => `+${commit}\n`).join('') }

  if (line === 'git worktree list --porcelain -z') return { stdout: listing(git, '\0') }

  if (line === 'git worktree list --porcelain') return { stdout: listing(git, '\n') }

  if (branch !== undefined) return git.heads[branch] === undefined ? NOT_FOUND : { stdout: `${git.heads[branch]}\n` }

  if (line === 'git rev-parse HEAD' && here !== undefined) return { stdout: `${git.heads[here.branch ?? ''] ?? ''}\n` }

  if (line === 'git symbolic-ref HEAD') return here?.branch == null ? { exitCode: 128 } : { stdout: `refs/heads/${here.branch}\n` }

  if (/^git (-c \S+ )?status --porcelain$/.test(line) && here !== undefined) return { stdout: (here.dirty ?? []).map(entry => `${entry}\n`).join('') }

  if (removed !== undefined) return removeTree(git, removed)

  if (ref !== undefined && sha !== undefined) return dropRef(git, ref, sha)

  return line.startsWith('git config --local --remove-section') ? {} : undefined
}

/** The plan of two branches with both worktrees made, approved, as `world` has it. */
export function bothBranches(extra: Partial<PlanItem> = {}): PlanItem {
  return planItem({ stacks: planItem().stacks.map(stack => ({ ...stack, branches: stack.branches.map(branch => (branch.name === UPPER ? { ...branch, worktree: UPPER_FOLDER } : branch)) })), ...extra })
}

/** Small work on the bottom branch, without a plan. */
export function act(extra: Partial<ActItem> = {}): ActItem {
  return { kind: 'act', session: 's1', goal: 'Escape quotes', issues: [], base: 'main', branch: { name: BOTTOM, tasks: [], worktree: FOLDER, pull: null }, handedOffAt: null, ...extra }
}

/** The passing gates of both branches at their commits. */
export function passed(changes: Record<string, unknown> = {}): GateSeed[] {
  return [gate(FOLDER, BOTTOM, 'pass', { head: CORE, ...changes }), gate(UPPER_FOLDER, UPPER, 'pass', { head: UI })]
}

/** A file that lists a running session, as Claude Code writes it. */
export function sessionFile(sessionId: string, pid: number, changes: Record<string, unknown> = {}): Record<string, string> {
  return { [`${SESSIONS}/${pid}.json`]: JSON.stringify({ sessionId, pid, pidDomain: 'here', ...changes }) }
}

/** What the simulated repository and its forge answer a command; undefined for one they do not know. */
export function answers(git: World): (line: string, cwd: string) => Reply | undefined {
  return (line, cwd) => {
    const other = Object.entries(git.others ?? {}).find(([folder]) => cwd === folder || cwd.startsWith(`${folder}/`))

    if (other !== undefined) return answers(other[1])(line, cwd)

    const failure = Object.entries(git.failing).find(([prefix]) => line.startsWith(prefix))

    return failure === undefined ? (gitReply(git, line, cwd) ?? forgeReply(git, line)) : { exitCode: 128, stderr: failure[1] }
  }
}

/** A session at the base checkout with this item registered, over `git`, with the plan's copies ticked, gates passed, and records of both branches in the base checkout. */
export async function finishing($: TestEngine, on: TestOn, git: World, item: PlanItem | ActItem = bothBranches(), extra: Extra = {}): Promise<Trace & { calls: string[] }> {
  const there = git.trees.filter(tree => tree.isGone !== true).map(tree => tree.path)
  const copyIn = (path: string) => (there.includes(path) ? TICKED : null)
  const dirs = { [ROOT]: [], ...Object.fromEntries(there.map(path => [path, []])), ...extra.dirs }
  const records = Object.fromEntries([BOTTOM, UPPER].map(branch => [`${recordsDir(ROOT, branch)}/review.json`, '{}']))
  const held: Extra['store'] = item.kind === 'act' ? { [itemsKey(ROOT)]: { version: 1, items: [item] } } : {}
  const host = { gates: passed(), isWholeFs: true, ...extra, respond: answers(git), dirs, files: { ...records, ...extra.files }, store: { ...held, ...extra.store } }

  return start($, on, item.kind === 'plan' ? item : bothBranches(), host, { draft: TICKED, bottom: copyIn(FOLDER), upper: copyIn(UPPER_FOLDER) })
}

/** The plan of another session, which holds both branches. */
export const OTHER = bothBranches({ session: 's2' })

/** What `ps` says of a process that is gone. */
export const GONE: Reply = { exitCode: 1, stderr: '' }

/** A session beside another one that holds the plan; `files` are the sessions Claude Code lists, `ps` what it says of each process, and `extra` what else the host has. */
export async function beside($: TestEngine, on: TestOn, files: Record<string, string>, ps: Reply = GONE, git: World = world(), extra: Extra = {}) {
  return finishing($, on, git, OTHER, { files, commands: { 'ps -p': ps }, ...extra })
}

/** An engine over the simulated repository and what the session left on disk and in the store, for reading the board outside the session: the test's own `$` raises events and has none of the engine's nouns. */
function engineOver(git: World, trace: Trace): EngineInterface {
  const respond = answers(git)
  const isThere = (path: string) => git.trees.some(tree => tree.path === path) || [...trace.files.keys()].some(file => file === path || file.startsWith(`${path}/`))
  const run = async (argv: readonly string[], init?: { cwd?: string }) => {
    const reply = respond(argv.join(' '), init?.cwd ?? '') ?? replyFor(GIT, argv) ?? { exitCode: 127 }

    return { exitCode: reply.exitCode ?? 0, stdout: reply.stdout ?? '', stderr: reply.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  const read = async (path: string) => trace.files.get(path) ?? Promise.reject(new Error(`read ${path} failed: ENOENT`))
  const stat = async (path: string) => (isThere(path) ? { kind: trace.files.has(path) ? 'file' : 'dir', size: 0, mtimeMs: 0, isLink: false, version: 1, realPath: path } : Promise.reject(new Error(`stat ${path} failed: ENOENT`)))

  return {
    process: { run },
    fs: { read, stat, exists: async (path: string) => isThere(path), list: async () => [] },
    store: { get: async (key: string, options?: { isVersioned?: boolean }) => (options?.isVersioned === true ? { value: trace.store.get(key), version: 1 } : trace.store.get(key)) },
    session: { cwd: async () => ROOT, id: async () => 's1' },
    env: { get: async (name: string) => (name === 'HOME' ? HOME : undefined) },
    clock: { now: async () => 1_000 },
    vcs: { list: async () => [], status: async () => ({ unknown: 'outside' }) },
    ui: { invalidate: () => undefined, toast: () => undefined },
  } as unknown as EngineInterface
}

/** The stage of the one registered item, from the board as a fresh read of disk and forge fills it. */
export async function stageNow(git: World, trace: Trace): Promise<Stage | null> {
  const engine = engineOver(git, trace)
  const item = parseItems(trace.store.get(itemsKey(ROOT)))[0]

  await refreshLocal(engine)
  await refreshForge(engine)

  return item === undefined ? null : itemStage(await boardItem(engine, ROOT, item, 's1'))
}

/** The key of the question in Needs you about giving up or taking over an item. */
export function consentItemKey(kind: string, id: string): string {
  return `c:${ROOT}:${kind}:${id}:${new Date(1_000).toISOString()}`
}

/** Answers the question about an item in the tab with the option at `index` (0 approves) and sends it. */
export async function consent($: TestEngine, kind: string, id = `plan:${SLUG}`, index = 0) {
  await sendPick($, consentItemKey(kind, id), index)
}

/** A question about work as the store holds it. */
type KeptConsent = { kind: string; detail: string; answer: ReturnType<typeof answerOf> | null }

/** The questions about giving up or taking over work that the store holds. */
export function keptConsents(trace: Trace): KeptConsent[] {
  return (trace.store.get(consentsKey(ROOT)) as { consents: KeptConsent[] } | undefined)?.consents ?? []
}

/** The records, drafts and worktree files left on disk. */
export function left(trace: Trace): string[] {
  return [...trace.files.keys()].filter(path => path.startsWith(`${ROOT}/.tasks/`) || path.startsWith(`${ROOT}-worktrees/`)).sort()
}
