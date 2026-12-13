import { UNIT_ID, workUnits } from '../plan'
import type { PlanTask } from '../state'

/** What a unit still waits on, by its ID: one entry per dependency not met yet. */
export type Waits = ReadonlyMap<string, readonly string[]>

/** What the wave picker reads: the plan's tasks, each unit's files, the units running now, the IDs to pick (null for all), and what each unit waits on; left out, a unit waits on every dependency that is not ticked; and the units set aside, which are neither started, held back nor waiting. */
export type WaveInput = { tasks: readonly PlanTask[]; files: ReadonlyMap<string, readonly string[]>; running: ReadonlySet<string>; only: readonly string[] | null; waits?: Waits; skip?: ReadonlySet<string> }

/** The units one wave starts, the ready ones held back by a file clash, and the ones waiting on unfinished tasks. */
export type Wave = { start: PlanTask[]; heldBack: PlanTask[]; waiting: PlanTask[] }

/** The task IDs a task or step waits for: its parent's dependencies and its own. */
export function waitsFor(task: PlanTask, tasks: readonly PlanTask[]): string[] {
  const parent = tasks.find(other => other.id === task.parent)

  return [...(parent?.dependsOn ?? []), ...task.dependsOn]
}

/** Whether a task or step waits for a task of the plan that is not ticked yet. */
export function isWaiting(task: PlanTask, tasks: readonly PlanTask[]): boolean {
  return waitsFor(task, tasks).some(id => tasks.find(other => other.id === id)?.done === false)
}

/** Whether a unit is still to build: not ticked, and a task or step ID rather than a line such as Review. */
export function isOpenUnit(unit: PlanTask): boolean {
  return !unit.done && UNIT_ID.test(unit.id)
}

/** Whether `only` names a unit, by its own ID or its task's. */
export function isNamed(unit: Pick<PlanTask, 'id' | 'parent'>, only: readonly string[]): boolean {
  return only.includes(unit.id) || (unit.parent !== null && only.includes(unit.parent))
}

function segments(path: string): string[] {
  const parts = path.trim().replace(/^\.\//, '').replace(/\/$/, '').split('/').filter(part => part !== '' && part !== '.')
  const cut = parts.indexOf('**')

  return cut === -1 ? parts : parts.slice(0, cut)
}

function globToRegExp(glob: string): RegExp {
  const pattern = glob.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')

  return new RegExp(`^${pattern}$`)
}

function segmentMatches(a: string, b: string): boolean {
  if (a === b) return true

  if (a.includes('*')) return globToRegExp(a).test(b)

  return b.includes('*') && globToRegExp(b).test(a)
}

/** Whether two paths can name the same place: the segments of the shorter one run contiguously inside the other. A `**` segment ends the path before it, since it can stand for any number of directories. */
export function overlaps(a: string, b: string): boolean {
  const left = segments(a)
  const right = segments(b)
  const [short, long] = left.length <= right.length ? [left, right] : [right, left]

  for (let start = 0; start + short.length <= long.length; start += 1) {
    if (short.every((part, at) => segmentMatches(part, long[start + at]))) return true
  }

  return false
}

function clash(own: readonly string[], other: readonly string[]): boolean {
  return own.length === 0 || other.length === 0 || own.some(path => other.some(taken => overlaps(path, taken)))
}

/** The next wave: the ready units and steps whose files clash with neither each other nor a unit running now. */
export function pickWave({ tasks, files, running, only, waits, skip }: WaveInput): Wave {
  const candidates = workUnits(tasks).filter(unit => isOpenUnit(unit) && !running.has(unit.id) && skip?.has(unit.id) !== true && (only === null || isNamed(unit, only)))
  const waiting = candidates.filter(unit => (waits === undefined ? isWaiting(unit, tasks) : (waits.get(unit.id)?.length ?? 0) > 0))
  const ready = candidates.filter(unit => !waiting.includes(unit))
  const start: PlanTask[] = []
  const heldBack: PlanTask[] = []
  const taken: (readonly string[])[] = [...running].map(id => files.get(id) ?? [])

  for (const unit of ready) {
    const own = files.get(unit.id) ?? []

    if (taken.some(other => clash(own, other))) {
      heldBack.push(unit)
    } else {
      start.push(unit)
      taken.push(own)
    }
  }

  return { start, heldBack, waiting }
}

/** The waves of a plan's top-level tasks: each one a wave after the latest task it or its steps wait for, with the tasks that wait on each other in a circle together in a last wave. Steps are not waves of their own, a wait on a step is a wait on its task, and a wait on an ID the plan does not have is ignored. */
export function wavesOf(tasks: readonly PlanTask[]): string[][] {
  const units = tasks.filter(task => task.parent === null && UNIT_ID.test(task.id))
  const ids = new Set(units.map(unit => unit.id))
  const unitOf = (id: string): string | undefined => {
    const parent = tasks.find(other => other.id === id)?.parent

    if (ids.has(id)) return id

    return parent !== null && parent !== undefined && ids.has(parent) ? parent : undefined
  }

  const waits = new Map(units.map(unit => {
    const own = [unit, ...tasks.filter(step => step.parent === unit.id)].flatMap(part => waitsFor(part, tasks))

    return [unit.id, [...new Set(own.map(unitOf).filter((id): id is string => id !== undefined && id !== unit.id))]] as const
  }))

  const waves: string[][] = []
  const placed = new Set<string>()
  let open = units.map(unit => unit.id)

  while (open.length > 0) {
    const wave = open.filter(id => (waits.get(id) ?? []).every(dep => placed.has(dep)))

    if (wave.length === 0) break

    waves.push(wave)
    wave.forEach(id => placed.add(id))
    open = open.filter(id => !placed.has(id))
  }

  if (open.length > 0) waves.push(open)

  return waves
}
