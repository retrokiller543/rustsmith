import type { EngineInterface, On } from 'claude-code'

import { approvals } from '../approvals'
import { runCheckCommand } from '../config/check'
import { loadConfig } from '../config/store'
import { messageOf, TOO_LONG } from '../errors'
import { plainCommit, type Verdict } from '../limits'
import { isImplementer } from '../runs'
import { shownBranch } from '../ship/input'
import { safeLine } from '../ship/model'
import { isFree, isUnplaced, placeOf, UnconfirmedError, type AgentCall, type Place } from './commit-place'
import type { Denied } from './target'

const CHECK_MINUTES = 5
const CHECK_TIMEOUT_MS = CHECK_MINUTES * 60_000
const SHOWN_CHARS = 3_000
const STOPPED = /still running after \d+/
const TERMINAL_CODES = /\u001b\[[0-?]*[ -/]*[@-~]/gu
const HIDDEN = /(?![\n\t])[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u{2800}]/gu
const FULL_STOP = /\.$/
const NOTHING_DONE = 'Nothing was committed'
const UNPLACED = "The mod does not know which worktree its brief named, so the project's check will not run."
const LEFT = ''

/** The branch checked out in a worktree is another one than it was when the commit was allowed, or when its check began. */
class MovedError extends Error {
  constructor(worktree: string, was: string | null, now: string | null) {
    super(`${worktree} now has ${shownBranch(now)} checked out, not ${shownBranch(was)}. ${NOTHING_DONE}; look at \`git status\` before you try again.`)
  }
}

/** How each plain commit of an agent was judged: the branch it was let through on by itself, or `LEFT` when the engine, a grant or a person answers for it. A commit without a record is held to what one let through must meet, so that a lost record never opens anything. */
const judged = approvals()

/** A refusal: its reason on one safe line, since parts of it come from git, the config and the engine, and below it what a check printed. */
function denial(reason: string, printed: readonly string[] = []): Denied {
  return { deny: [safeLine(`The commit was refused: ${reason}`), ...printed].join('\n') }
}

/** The refusal of a commit that failed to be checked; it blames a change of the branch only when there was one. */
function denialOf(error: unknown): Denied {
  const reason = messageOf(error)

  if (error instanceof MovedError) return denial(reason)

  return denial(error instanceof UnconfirmedError ? `it could not be confirmed: ${reason.replace(FULL_STOP, '')}. ${NOTHING_DONE}; try again, and report it when it stays so.` : `it could not be checked: ${reason}`)
}

/** A verdict that is not the mod's own yes to a commit: remembers by the call's ID that somebody else answers for it, and answers the verdict. */
export function leftTo(call: AgentCall, verdict: Verdict): Verdict {
  if (call.id !== undefined && plainCommit(call.command) !== null) judged.remember(call.id, LEFT)

  return verdict
}

/** The verdict on a limited command: `allowed` when it is a commit the implementer may make by itself, else `limited`, which also says why when that cannot be told, and that no check will run when the mod knows no worktree to run it in. */
export async function commitVerdict($: EngineInterface, call: AgentCall, allowed: Verdict, limited: Verdict): Promise<Verdict> {
  try {
    if (await isOwnCommit($, call)) return allowed

    return leftTo(call, isUnplaced(call) ? { ...limited, reason: `${limited.reason} ${UNPLACED}` } : limited)
  } catch (error) {
    return leftTo(call, { ...limited, reason: safeLine(`${limited.reason} Whether the agent may make it by itself could not be confirmed: ${messageOf(error)}`) })
  }
}

/** Whether a limited command is a commit the implementer may make by itself. Remembers the branch by the call's ID, so that the commit runs only while it is the same. Rejects when that cannot be told. */
async function isOwnCommit($: EngineInterface, call: AgentCall): Promise<boolean> {
  const place = await placeOf($, call)

  if (place === null || !(await isFree($, call, place)) || place.branch === null) return false

  if (call.id !== undefined) judged.remember(call.id, place.branch)

  return true
}

/** The end of what a command printed, from the start of a line, without terminal codes and without characters that are not seen or turn the direction of the text. */
function endOf(output: string): string {
  const text = output.replace(TERMINAL_CODES, '').replace(HIDDEN, '').trim()
  const tail = text.slice(-SHOWN_CHARS)

  return tail === text ? text : `[…]\n${tail.slice(tail.indexOf('\n') + 1)}`
}

/** Runs the project's commit check in a worktree, in the sandbox when the person has it on; null when it passes, else the refusal of the commit. */
async function checkRefusal($: EngineInterface, command: string, worktree: string): Promise<Denied | null> {
  const check = `the project's commit check \`${command}\``

  try {
    const run = await runCheckCommand($, command, worktree, CHECK_TIMEOUT_MS)
    const printed = [run.stdout, run.stderr].map(endOf).filter(text => text !== '')

    return run.exitCode === 0 ? null : denial(`${check} failed with exit ${run.exitCode} in ${worktree}. Fix it, then commit again.`, printed)
  } catch (error) {
    const reason = messageOf(error)

    return denial(STOPPED.test(reason) ? `${check} ran longer than ${CHECK_MINUTES} minutes in ${worktree} and was stopped.` : `${check} could not run in ${worktree}: ${reason}.`)
  }
}

/** The same place when its branch is still the one it was; throws what is known of it otherwise. */
function unmoved(place: Place | null, was: string | null): Place {
  if (place === null) throw new UnconfirmedError('nobody can tell any more whether the commit runs in the worktree of the brief')

  if (place.branch !== was) throw new MovedError(place.home.worktree, was, place.branch)

  return place
}

/** The place of a commit that is about to run; null when it is none in the worktree of the agent's brief. One that somebody else answers for may be anywhere; every other one, also when its record was lost, must still be in that worktree, on the branch it was let through on, and free. */
async function placeNow($: EngineInterface, call: AgentCall, record: string | null): Promise<Place | null> {
  const place = await placeOf($, call)

  if (record === LEFT) return place

  const same = unmoved(place, record ?? place?.branch ?? null)

  if (!(await isFree($, call, same))) throw new UnconfirmedError(`${same.home.worktree} has ${shownBranch(same.branch)} checked out, which is not free to commit to, and the mod knows of no approval`)

  return same
}

/**
 * Why a commit that is about to run may not; null when it may. Every plain commit in the worktree of the
 * agent's brief gets the project's check, also one a person or a grant allowed. The config is read from the
 * repository the board knew, and a bare one has none. The place is asked anew once the check is over, since
 * that can take minutes.
 */
async function commitRefusal($: EngineInterface, call: AgentCall): Promise<Denied | null> {
  if (plainCommit(call.command) === null) return null

  const record = judged.take(call.id)

  if (record === null && !(await isImplementer($, call.agentId))) return null

  const place = await placeNow($, call, record)

  if (place === null || place.isBare) return null

  const command = (await loadConfig($, place.home.repo))?.checks.commit ?? null

  if (command === null) return null

  const refusal = await checkRefusal($, command, place.home.worktree)

  if (refusal === null) unmoved(await placeNow($, call, record), place.branch)

  return refusal
}

/**
 * Runs the commit check where an implementer's commit is about to run, after every permission is settled, so it
 * runs once for each commit and never for a permission that is only judged. The wait costs none of the hook's own
 * time: the engine lets the calls of one `tool.run` hook take 20 minutes, and one command 10. When the hook
 * itself fails, a commit is refused and every other command runs.
 */
export function registerCommitHooks(on: On) {
  on('tool.run', { tool: 'Bash' }, async ($, e, next) => {
    const call = e.agentId === undefined ? null : { agentId: e.agentId, id: e.tool_use_id, command: e.command }
    const refused = call === null ? null : await commitRefusal($, call).catch(denialOf)

    return refused ?? next(e)
  }).catch(($, e, next) => (next.called || e.agentId === undefined || plainCommit(e.command) === null ? next(e) : denial(`it could not be checked: ${next.error.message ?? TOO_LONG}.`)))
}
