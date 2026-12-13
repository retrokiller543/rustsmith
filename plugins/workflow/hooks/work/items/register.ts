import type { EngineInterface, On } from 'claude-code'

import { TOO_LONG } from '../errors'
import { noticeInbox, refreshAfter } from '../inbox/register'
import { safeLine } from '../ship/model'
import { isPlanNamed } from '../tasks/plan-path'
import { runWork } from './actions'
import { frozenRefusal, unjudged } from './guard'
import { refusalOf, WORK_SCHEMA } from './tool'

const WORK_TOOL = 'work'
const WORK_NAME = 'mcp__workflow__work'

export async function registerWorkTool($: EngineInterface) {
  await $.tool.register({
    name: WORK_TOOL,
    description:
      'Register what this session works on and get the worktree to do it in. A plan: draft, write it, ready, the person approves it in Needs you, approve; then branch for each later branch. Small work without a plan: start. Both end alike: handoff once every pull request is green, cleanup once every one is merged; give-up and take-over need the person, who is asked in Needs you. The mod makes every worktree beside the project and commits the approved plan, while you stay in the base checkout. Only the person can approve a plan, and an approved one is frozen except for ticks and ## Deviations.',
    inputSchema: WORK_SCHEMA,
  })
}

/** Runs a `work` call; a refusal is the tool's deny, any other failure rejects. */
async function replyTo($: EngineInterface, input: Record<string, unknown>, agentId: string | undefined): Promise<{ result: string } | { deny: string }> {
  try {
    return { result: await runWork($, input, agentId) }
  } catch (error) {
    const refusal = refusalOf(error)

    if (refusal === null) throw error

    return { deny: refusal }
  }
}

export function registerWorkHooks(on: On) {
  on('tool.run', { tool: WORK_NAME }, async ($, e) => {
    await noticeInbox($)

    const reply = await replyTo($, e as Record<string, unknown>, e.agentId)
    const note = await refreshAfter($)

    return 'deny' in reply ? reply : { result: `${reply.result}${note}` }
  }).catch(($, e, next) => ({ deny: safeLine(`work failed: ${next.error.message ?? TOO_LONG}. It is safe to call it again.`) }))
}

/**
 * Keeps Write and Edit from changing an approved plan; a plan changed through Bash is not seen
 * here. Registered before the mod's other `tool.call` hooks: when several of a mod's hooks match a
 * call and one fails, the engine asks the `.catch` of the first one, and only these refuse. Since
 * `frozenRefusal` refuses on its own errors, that `.catch` answers a time-out or another hook's
 * failure, and refuses only a file named `plan.md`, so a fault elsewhere in the mod does not stop
 * every Write and Edit. A link of another name to a plan goes through then, and only then.
 */
export function registerFreezeHooks(on: On) {
  on('tool.call', { tool: 'Write' }, async ($, e, next) => (await frozenRefusal($, e)) ?? next(e)).catch(($, e, next) => (next.called || !isPlanNamed(e.file_path) ? next(e) : unjudged(e, next.error.message ?? TOO_LONG)))

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => (await frozenRefusal($, e)) ?? next(e)).catch(($, e, next) => (next.called || !isPlanNamed(e.file_path) ? next(e) : unjudged(e, next.error.message ?? TOO_LONG)))
}
