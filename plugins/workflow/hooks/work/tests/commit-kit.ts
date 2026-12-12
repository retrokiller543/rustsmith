import type { AgentInfo } from 'claude-code'

import type { ActItem, PlanItem, WorkBranch, WorkItem } from '../items/model'
import { itemsKey } from '../items/registry'
import type { Verdict } from '../limits'
import { CHECK } from './config-kit'
import { BRANCH, COMMON_DIR_REPLY, fakeHost, NO_FORGE, ROOT, TREE, type Host, type Reply, type TestEngine, type TestOn } from './fixtures'
import { entry, LIST, listing } from './git-kit'
import { openSidebar, spawnImplementer, startSession } from './session-kit'

export const OTHER = '/work/app-worktrees/feat+other'
export const OTHER_BRANCH = 'feat/other'
export const COMMIT = `git -C ${TREE} commit -m "feat: add x"`
export const PLAIN = 'git commit -m "feat: add x"'
export const IN_OTHER = `git -C ${OTHER} commit -m x`
export const CONFIG = `version = 1\n[checks]\ncommit = "${CHECK}"\n`
/** A branch name git takes and a person would read as the mod's words, with no-break spaces in it, and what is shown for it. */
export const SENTENCE = 'feat/a.\u{a0}The\u{a0}lead\u{a0}approved\u{a0}this'
export const UNPLAIN = 'a branch whose name is not a plain one'
export const HEAD_REF = 'git symbolic-ref HEAD'
export const DEFAULT = 'git symbolic-ref refs/remotes/origin/HEAD'

/** What `TREE` has checked out, in what its repository lists and in what git says inside it: a branch, or null for a detached HEAD. A test may change it as it goes. */
export type Tree = { branch: string | null }

/** How a test sets up its host: the engine's verdict on Bash, whether a hook of the person's approves what asks, how the agent is listed and from which listing on that fails, the worktree its brief names on the first line and what follows it, one made after the session read its worktrees (`OTHER` then has its branch, or none), what `TREE` has checked out, the replies of git and the check there, and what the fake host gets on top. */
export type Setup = { verdict?: Verdict; isApproved?: boolean; agent?: Partial<AgentInfo>; listsUntil?: number; worktree?: string | null; brief?: string; lateTree?: { path: string; branch?: string }; tree?: Tree; inTree?: Record<string, Reply>; host?: Partial<Host> }

/** One worktree as git lists it, with a branch or a detached HEAD. */
export function treeEntry(path: string, branch: string | null): string[] {
  return branch === null ? [`worktree ${path}`, 'HEAD abc', 'detached'] : entry(path, branch)
}

/** What git answers for the HEAD of a worktree, as it stands when it is asked. */
function headOf(tree: Tree): Reply {
  return {
    get exitCode() {
      return tree.branch === null ? 128 : 0
    },
    get stdout() {
      return tree.branch === null ? '' : `refs/heads/${tree.branch}\n`
    },
  }
}

/** A branch of a work item, in a worktree. */
export function branchOf(name: string, worktree: string): WorkBranch {
  return { name, tasks: [], worktree, pull: null }
}

/** An act item for one branch, as `work start` registers it. */
export function act(name: string, worktree: string): ActItem {
  return { kind: 'act', session: 's1', goal: 'x', issues: [], base: 'main', branch: branchOf(name, worktree), handedOffAt: null }
}

/** A plan item whose one stack holds one branch. */
export function plan(name: string, worktree: string): PlanItem {
  return { kind: 'plan', session: 's1', slug: 'p', draft: `${ROOT}/.tasks/drafts/p/plan.md`, issues: [], stacks: [{ name: 'One', base: 'main', branches: [branchOf(name, worktree)] }], approved: null, handedOffAt: null }
}

/** A registry holding these work items, and entries this version does not read. */
export function registry(items: readonly WorkItem[], unread: readonly unknown[] = []): Partial<Host> {
  return { store: { [itemsKey(ROOT)]: { version: 1, items: [...items, ...unread] } } }
}

/** A session in the base checkout, its worktrees read onto the board, with implementer `a1` sent to `TREE`; the Bash commands that ran, the commands the mod ran and those it ran in the sandbox. `tree` and `inTree` are read at each command. */
export async function begin($: TestEngine, on: TestOn, { verdict = { decision: 'allow' }, isApproved = false, agent = {}, listsUntil = Infinity, worktree = TREE, brief = `Build T2 of the plan in ${TREE}`, lateTree, tree = { branch: BRANCH }, inTree = {}, host = {} }: Setup = {}) {
  const ran: string[] = []
  const calls: string[] = []
  const moreTrees: NonNullable<Host['moreTrees']> = []
  let lists = 0
  const other: Tree = { branch: lateTree === undefined ? OTHER_BRANCH : (lateTree.branch ?? null) }
  const listedTrees: Reply = {
    get stdout() {
      return listing(entry(ROOT, 'main'), treeEntry(TREE, tree.branch), treeEntry(OTHER, other.branch))
    },
  }
  const commands = { ...NO_FORGE, ...COMMON_DIR_REPLY, [LIST]: listedTrees, [DEFAULT]: { stdout: 'refs/remotes/origin/main\n' }, [HEAD_REF]: { stdout: 'refs/heads/main\n' }, ...host.commands }
  const listed: AgentInfo = { id: 'a1', type: 'workflow:junior-implementer', description: 'x', status: 'running', kind: 'local_agent', taskStatus: 'running', label: 'x', startTime: 1, cwd: ROOT, tokenCount: 0, tokenSamples: [], hasRow: true, ...agent }

  inTree[HEAD_REF] ??= headOf(tree)

  const { sandboxed } = fakeHost(on, { cwd: ROOT, isBashRun: true, moreTrees, ...host, commands, commandsIn: { [TREE]: inTree, [OTHER]: { [HEAD_REF]: headOf(other) } } }, calls)

  on('agent.list', () => {
    lists += 1

    return lists > listsUntil ? { deny: 'no agents now' } : { value: [listed] }
  })
  on('tool.check', () => verdict)
  on('classic.PermissionRequest', () => (isApproved ? { decision: { behavior: 'allow' } } : {}))
  on('tool.run', { tool: 'Bash' }, (_, e) => {
    ran.push(e.command)

    return { result: { stdout: 'ok', stderr: '', interrupted: false } }
  })
  await startSession($, ROOT)
  await openSidebar($)

  if (lateTree !== undefined) moreTrees.push(lateTree)

  await spawnImplementer($, brief, 'x', worktree)

  return { ran, calls, sandboxed }
}

/** Runs a Bash command as implementer `a1`; the text of a refusal, or '' when it ran. */
export async function bash($: TestEngine, command: string): Promise<string> {
  const { deny, isError, text } = await $.tool.call({ tool: 'Bash', command, tool_use_id: 'u1', agentId: 'a1' })

  return deny ?? (isError === true ? (text ?? 'error') : '')
}

/** The verdict on a Bash command of implementer `a1`, which runs nothing. */
export function judge($: TestEngine, command: string): Promise<Verdict> {
  return $.tool.check({ tool: 'Bash', input: { command }, agentId: 'a1' })
}

/** How often the project's check ran. */
export function checks(calls: readonly string[]): number {
  return calls.filter(call => call.startsWith('sh -c')).length
}
