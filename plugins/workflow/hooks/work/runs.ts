import type { AgentInfo, EngineInterface } from 'claude-code'

import { TASK_ID_SOURCE } from './plan'
import type { Home, Run, RunStatus, Tier } from './state'
import { board, checkoutAt, repaint } from './state'

const TIER_BY_AGENT: Record<string, Tier> = {
  'junior-implementer': 'junior',
  implementer: 'standard',
  'senior-implementer': 'senior',
}
const TASK_ID = new RegExp(`\\b${TASK_ID_SOURCE}\\b`)
const WORKTREE_LINE = /\*\*Worktree:\*\*\s*(\S+)/
const HOME_LINE = /^\*\*Worktree:\*\*[ \t]*(\S.*?)[ \t]*$/gm
const FRAMED = /^(?:`([^`]+)`|"([^"]+)"|'([^']+)'|<([^>]+)>|\(([^)]+)\)|\[([^\]]+)\])/
const PATH_FRAME = /^[`'"<([]+|[`'">)\],.;:]+$/g
const END_SLASHES = /\/+$/
const PATH_FIELDS = ['file_path', 'path', 'notebook_path', 'cwd'] as const
const FORGET_AFTER_MS = 10 * 60_000

/** The parts of a subagent spawn the sidebar labels a run with; `resume` names the agent a spawn brings back. */
type Spawn = { description: string; prompt: string; resume?: { agentId: string } }

/** What a resumed agent keeps of its earlier run, once the board forgot the run. */
type Kept = Pick<Run, 'label' | 'checkout' | 'isNamed' | 'home'>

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

/**
 * What each `**Worktree:**` line of a brief can be read as, the longest reading last: the path inside quotes,
 * backticks or brackets, else every start of the line that ends before a space, since a path may hold spaces and
 * other words may follow it. Only lines that start with the label count, not text quoted from elsewhere.
 */
function homeReadings(prompt: string): string[][] {
  return [...prompt.matchAll(HOME_LINE)].map(([, line = '']) => {
    const framed = FRAMED.exec(line)?.slice(1).find(path => path !== undefined)
    const starts = framed === undefined ? [...line.matchAll(/\s+|$/g)].map(space => line.slice(0, space.index)) : [framed]

    return starts.map(path => path.replace(PATH_FRAME, '').replace(END_SLASHES, ''))
  })
}

/** Where a brief lets its agent commit, with the repository and branch the board knows for it. Read strictly, since it is a permission: every line must fit exactly one checkout, and all the same one; null otherwise. */
function homeIn(prompt: string): Home | null {
  const fitting = homeReadings(prompt).map(readings => board.checkouts.filter(checkout => readings.includes(checkout.path)))
  const checkout = fitting[0]?.[0]

  if (checkout === undefined || fitting.some(found => found.length !== 1 || found[0] !== checkout)) return null

  return { worktree: checkout.path, repo: checkout.repo, branch: checkout.branch }
}

/** Whether a `**Worktree:**` line of a brief, read whole, is no checkout the board knows, such as one made since its last refresh. */
export function namesUnknown(prompt: string): boolean {
  return homeReadings(prompt).some(readings => !board.checkouts.some(checkout => checkout.path === readings.at(-1)))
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
    home: kept === undefined ? homeIn(spawn.prompt) : kept.home,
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

    forgotten.set(agentId, { label: run.label, checkout: run.checkout, isNamed: run.isNamed, home: run.home })
    board.runs.delete(agentId)
  }
}

/** The IDs of the units of a worktree's plan whose agents are running now: the first word of a run's label. */
export function runningIn(worktree: string): Set<string> {
  const home = checkoutAt(worktree)?.path ?? worktree
  const runs = [...board.runs.values()].filter(run => run.status === 'running' && run.checkout === home)

  return new Set(runs.map(run => run.label.split(' ')[0] ?? ''))
}
