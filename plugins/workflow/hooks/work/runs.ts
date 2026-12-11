import type { AgentInfo, EngineInterface } from 'claude-code'

import { TASK_ID_SOURCE } from './plan'
import type { RunStatus, Tier } from './state'
import { board, checkoutAt, repaint } from './state'

const TIER_BY_AGENT: Record<string, Tier> = {
  'junior-implementer': 'junior',
  implementer: 'standard',
  'senior-implementer': 'senior',
}
const TASK_ID = new RegExp(`\\b${TASK_ID_SOURCE}\\b`)
const WORKTREE_LINE = /\*\*Worktree:\*\*\s*(\S+)/
const PATH_FIELDS = ['file_path', 'path', 'notebook_path', 'cwd'] as const
const FORGET_AFTER_MS = 10 * 60_000

/** The parts of a subagent spawn the sidebar labels a run with. */
type Spawn = { description: string; prompt: string }

export function tierOf(subagentType: string): Tier | null {
  const name = subagentType.slice(subagentType.lastIndexOf(':') + 1)

  return TIER_BY_AGENT[name] ?? null
}

/**
 * Whether an agent is held to the implementer limits: it or an agent above it (walking `parentId`) is an
 * implementer, one this board started or one the host lists under an implementer type (one started
 * before a reload). An agent an implementer spawns runs under its own type, so its parent decides.
 */
export async function isImplementer($: EngineInterface, agentId: string): Promise<boolean> {
  if (board.runs.has(agentId)) return true

  return hasImplementerLine(await $.agent.list(), agentId)
}

function hasImplementerLine(listed: readonly AgentInfo[], agentId: string): boolean {
  const byId = new Map(listed.map(agent => [agent.id, agent]))
  const seen = new Set<string>()
  let current: string | undefined = agentId

  while (current !== undefined && !seen.has(current)) {
    const agent = byId.get(current)

    if (board.runs.has(current) || (agent !== undefined && tierOf(agent.type) !== null)) return true

    seen.add(current)
    current = agent?.parentId
  }

  return false
}

export function checkoutIn(prompt: string): string | null {
  const named = WORKTREE_LINE.exec(prompt)?.[1]
  const byLength = [...board.checkouts].sort((a, b) => b.path.length - a.path.length)

  if (named !== undefined) return checkoutAt(named)?.path ?? named

  return byLength.find(checkout => prompt.includes(checkout.path))?.path ?? null
}

export function runStarted($: EngineInterface, agentId: string, tier: Tier, spawn: Spawn, model: string) {
  const task = TASK_ID.exec(spawn.prompt)?.[0]

  board.runs.set(agentId, {
    agentId,
    tier,
    label: task === undefined ? spawn.description : `${task} ${spawn.description}`,
    model,
    startedAt: Date.now(),
    endedAt: null,
    status: 'running',
    lastTool: null,
    checkout: checkoutIn(spawn.prompt),
  })
  repaint($)
}

export function runEnded($: EngineInterface, agentId: string, status: RunStatus) {
  const run = board.runs.get(agentId)

  if (run === undefined) return

  run.status = status
  run.endedAt = Date.now()
  repaint($)
}

export function runUsedTool($: EngineInterface, agentId: string, tool: string, input: object) {
  const run = board.runs.get(agentId)
  const fields = input as Record<string, unknown>
  const paths = PATH_FIELDS.map(field => fields[field]).filter(value => typeof value === 'string')
  const checkout = paths.map(path => checkoutAt(path)).find(found => found !== null)

  if (run === undefined) return

  run.lastTool = tool

  if (checkout !== undefined && checkout !== null) run.checkout = checkout.path

  repaint($)
}

export function forgetFinishedRuns() {
  const cutoff = Date.now() - FORGET_AFTER_MS

  for (const [agentId, run] of board.runs) {
    if (run.endedAt !== null && run.endedAt < cutoff) board.runs.delete(agentId)
  }
}
