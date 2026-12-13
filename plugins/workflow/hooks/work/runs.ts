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
const PATH_FRAME = /^[`'"<([]+|[`'">)\],.;:]+$/g
const PATH_FIELDS = ['file_path', 'path', 'notebook_path', 'cwd'] as const
const FORGET_AFTER_MS = 10 * 60_000

/** The parts of a subagent spawn the sidebar labels a run with; `resume` names the agent a spawn brings back. */
type Spawn = { description: string; prompt: string; resume?: { agentId: string } }

/** What a resumed agent keeps of its earlier run, once the board forgot the run. */
type Kept = { label: string; checkout: string | null; isNamed: boolean }

const forgotten = new Map<string, Kept>()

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

/** The path a prompt's `**Worktree:**` line names, without the backticks, quotes, brackets or full stop around it; null when it names none. */
function namedPath(prompt: string): string | null {
  const named = WORKTREE_LINE.exec(prompt)?.[1]?.replace(PATH_FRAME, '')

  return named === undefined || named === '' ? null : named
}

/** Whether a prompt's `**Worktree:**` line names a known checkout: only such a run is pinned to it. */
function isNamedKnown(prompt: string): boolean {
  const named = namedPath(prompt)

  return named !== null && checkoutAt(named) !== null
}

export function checkoutIn(prompt: string): string | null {
  const named = namedPath(prompt)
  const byLength = [...board.checkouts].sort((a, b) => b.path.length - a.path.length)

  if (named !== null) return checkoutAt(named)?.path ?? named

  return byLength.find(checkout => prompt.includes(checkout.path))?.path ?? null
}

/** Starts a run for an agent. A resumed agent keeps the label and checkout of its earlier run, also once the board forgot it, since the message that resumes it may name no task or another one. */
export function runStarted($: EngineInterface, agentId: string, tier: Tier, spawn: Spawn, model: string) {
  const task = TASK_ID.exec(spawn.prompt)?.[0]
  const kept = spawn.resume === undefined ? undefined : (board.runs.get(agentId) ?? forgotten.get(agentId))

  board.runs.set(agentId, {
    agentId,
    tier,
    label: kept?.label ?? (task === undefined ? spawn.description : `${task} ${spawn.description}`),
    model,
    startedAt: Date.now(),
    endedAt: null,
    status: 'running',
    lastTool: null,
    checkout: kept === undefined ? checkoutIn(spawn.prompt) : kept.checkout,
    isNamed: kept === undefined ? isNamedKnown(spawn.prompt) : kept.isNamed,
  })
  forgotten.delete(agentId)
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

  if (!run.isNamed && checkout !== undefined && checkout !== null) run.checkout = checkout.path

  repaint($)
}

export function forgetFinishedRuns() {
  const cutoff = Date.now() - FORGET_AFTER_MS

  for (const [agentId, run] of board.runs) {
    if (run.endedAt === null || run.endedAt >= cutoff) continue

    forgotten.set(agentId, { label: run.label, checkout: run.checkout, isNamed: run.isNamed })
    board.runs.delete(agentId)
  }
}

/** The IDs of the units of a worktree's plan whose agents are running now: the first word of a run's label. */
export function runningIn(worktree: string): Set<string> {
  const home = checkoutAt(worktree)?.path ?? worktree
  const runs = [...board.runs.values()].filter(run => run.status === 'running' && run.checkout === home)

  return new Set(runs.map(run => run.label.split(' ')[0] ?? ''))
}
