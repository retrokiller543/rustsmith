import type { PlanTask } from '../state'

/** The units `run_tasks` started, by worktree, each with its agent's ID once the engine gave one. */
const started = new Map<string, Map<string, string | null>>()

/** Records a unit as started before its spawn is awaited, so a call that runs meanwhile sees it. */
export function noteStarted(worktree: string, unit: string) {
  started.set(worktree, (started.get(worktree) ?? new Map()).set(unit, null))
}

/** The agents whose reports arrived, so one that is noted after its report does not leave its unit on record. */
const reported = new Set<string>()

/** Every agent `run_tasks` started since the mod loaded; a report does not take it off, since the agent may be resumed. */
const agents = new Set<string>()

/** Whether `run_tasks` started an agent, as far as the mod has seen since it loaded. */
export function hasStartedAgent(agentId: string): boolean {
  return agents.has(agentId)
}

/** Records the agent a started unit got, so its report can clear the unit; a unit forgotten meanwhile, or whose agent already reported, stays off the record. */
export function noteAgent(worktree: string, unit: string, agentId: string) {
  const units = started.get(worktree)

  agents.add(agentId)

  if (units?.has(unit) !== true) return

  if (reported.has(agentId)) units.delete(unit)
  else units.set(unit, agentId)
}

/** Forgets a unit of a worktree: its spawn was refused, or it was ticked. */
export function forgetUnit(worktree: string, unit: string) {
  started.get(worktree)?.delete(unit)
}

/** Forgets the unit an agent was started for, once its report arrives. */
export function forgetAgent(agentId: string) {
  reported.add(agentId)

  for (const units of started.values()) {
    for (const [unit, agent] of units) {
      if (agent === agentId) units.delete(unit)
    }
  }
}

/** The IDs of the units `run_tasks` started in a worktree that are neither reported nor ticked. */
export function startedIn(worktree: string): string[] {
  return [...(started.get(worktree)?.keys() ?? [])]
}

/** The units of a worktree on record as started that the plan's `tasks` no longer show as open: they are forgotten, and the rest are returned. */
export function openStarted(worktree: string, tasks: readonly PlanTask[]): string[] {
  for (const id of startedIn(worktree)) {
    if (tasks.find(task => task.id === id)?.done !== false) forgetUnit(worktree, id)
  }

  return startedIn(worktree)
}
