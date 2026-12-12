import type { AgentInfo, EngineInterface } from 'claude-code'

import { branchesOf } from '../items/checks'
import { foreignReason, worktreesOf } from '../items/git'
import { everyItem } from '../items/registry'
import { plainCommit } from '../limits'
import { commonDirOf } from '../record-files'
import { defaultBranchOf } from '../ship/facts'
import { shownBranch } from '../ship/input'
import { isProtected, NO_DEFAULT } from '../ship/refusals'
import { board, type Home } from '../state'

const END_SLASHES = /\/+$/
/** The end of a `foreignReason` that shows a path an agent can choose, which would read as the mod's own words in a question. */
const FOREIGN_PATH = /: its git directory is .*$/s

/** A Bash call of a subagent, as the hooks of `tool.check` and `tool.run` know it. */
export type AgentCall = { agentId: string; id: string | undefined; command: string }

/** Where a plain commit of an agent lands: the worktree its brief named, the branch checked out there (null for a detached HEAD), whether another worktree has that branch too, and whether the repository is bare, which has no base checkout and so no config. */
export type Place = { home: Home; branch: string | null; isShared: boolean; isBare: boolean }

/** A fact about a commit could not be told, such as a git command that failed or a worktree that is not the one its repository lists; the message names the fact. */
export class UnconfirmedError extends Error {}

/** The agent as the host lists it. Throws an `UnconfirmedError` for one it does not list, whose folder and parent nobody can tell. */
async function listed($: EngineInterface, agentId: string): Promise<AgentInfo> {
  const agent = (await $.agent.list()).find(one => one.id === agentId)

  if (agent === undefined) throw new UnconfirmedError(`agent ${agentId} is not listed, so nobody can tell where its shell starts or who started it`)

  return agent
}

/**
 * What is checked out in a worktree. The repository the board knew is asked, not the worktree: an agent can
 * rewrite the worktree's `.git` file or its HEAD, so what git says inside it must agree with what the
 * repository lists for it. A repository is only taken for a bare one when its git directory is the folder git
 * lists, since a setting in a normal one makes git say so too. Throws an `UnconfirmedError` when any of it does
 * not agree, when git cannot tell, and for a repository kept apart from its checkout, as a submodule's is: git
 * lists its git directory first, where no config is ever found.
 */
async function checkedOut($: EngineInterface, home: Home): Promise<Place> {
  const { repo, worktree } = home
  const found = await worktreesOf($, repo)

  if ('reason' in found) throw new UnconfirmedError(`nobody can tell what ${worktree} has checked out, since git could not list the worktrees of ${repo}`)

  const [main] = found.listed
  const [entry, ...more] = found.listed.filter(one => one.path === worktree)
  const isGitDir = main !== undefined && (await commonDirOf($, repo)) === main.path
  const isBare = main?.isBare === true && isGitDir

  if (isGitDir && !isBare) throw new UnconfirmedError(`git keeps the repository of ${worktree} apart from its checkout, so there is no base checkout to read the config from`)

  if (!isBare && (main === undefined || main.isBare || main.path !== repo)) throw new UnconfirmedError(`git does not name ${repo} as the base checkout of ${worktree}`)

  if (entry === undefined || more.length > 0) throw new UnconfirmedError(`git does not list ${worktree} once as a worktree of ${repo}`)

  const { branch } = entry
  const foreign = await foreignReason($, repo, branch, worktree)

  if (foreign !== null) throw new UnconfirmedError(foreign.replace(FOREIGN_PATH, ''))

  return { home, branch, isShared: branch !== null && found.listed.filter(one => one.branch === branch).length > 1, isBare }
}

/**
 * Where a command commits when it is a plain commit, as `plainCommit` reads it, at exactly the worktree the
 * agent's brief named: the folder its `git -C` names, else the one the engine starts the agent's shell in,
 * which no `cd` of an earlier call changes. Null for every other command and place. Throws an
 * `UnconfirmedError` when the commit is meant for that worktree and what is checked out there cannot be told.
 */
export async function placeOf($: EngineInterface, { agentId, command }: AgentCall): Promise<Place | null> {
  const commit = plainCommit(command)
  const home = board.runs.get(agentId)?.home ?? null

  if (commit === null || home === null) return null

  const folder = commit.folder?.replace(END_SLASHES, '') ?? (await listed($, agentId)).cwd

  return folder === home.worktree ? checkedOut($, home) : null
}

/** Whether a command is a plain commit of an agent whose brief named no worktree the mod knows, so that nobody can tell whether the project's check is due. */
export function isUnplaced({ agentId, command }: AgentCall): boolean {
  return plainCommit(command) !== null && (board.runs.get(agentId)?.home ?? null) === null
}

/** Whether the registry gives the worktree to another branch, or the branch to another worktree. Rejects when an entry of it does not read, since that one may. */
async function isRegisteredElsewhere($: EngineInterface, { repo, worktree }: Home, branch: string): Promise<boolean> {
  const held = (await everyItem($, repo)).flatMap(item => (item.kind === 'plan' ? branchesOf(item.stacks) : [item.branch]))

  return held.some(one => one.worktree !== null && (one.worktree === worktree) !== (one.name === branch))
}

/**
 * Whether an implementer may commit at a place without anybody's approval: the main conversation started the
 * agent, the worktree is a linked one, and its branch is checked out nowhere else, not protected and not
 * registered to another worktree. Throws an `UnconfirmedError` when the agent or origin's default branch is
 * unknown, and before all else when the branch is not the one the worktree had as the agent started: a HEAD that
 * was rewritten looks to git like a branch that was switched to, and whoever is asked must read which it is.
 */
export async function isFree($: EngineInterface, { agentId }: AgentCall, { home, branch, isShared, isBare }: Place): Promise<boolean> {
  if (isBare || home.worktree === home.repo) return false

  if (branch !== home.branch) throw new UnconfirmedError(`${home.worktree} has ${shownBranch(branch)} checked out, not ${shownBranch(home.branch)} as when the agent started`)

  if (branch === null || isShared) return false

  if ((await listed($, agentId)).parentId !== undefined) return false

  const defaultBranch = await defaultBranchOf($, home.repo)

  if (isProtected(branch, defaultBranch)) return false

  if (defaultBranch === null) throw new UnconfirmedError(`${home.repo}: ${NO_DEFAULT}`)

  return !(await isRegisteredElsewhere($, home, branch))
}
