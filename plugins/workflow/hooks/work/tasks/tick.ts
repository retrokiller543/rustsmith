import { parsePlan } from '../plan'

/** What ticking a task or step did: the plan text with its line ticked, or why it was not ticked. */
export type TickResult = { kind: 'ticked'; text: string } | { kind: 'already' } | { kind: 'missing' } | { kind: 'open-steps'; steps: string[] }

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/

/** The line of a task or step `id` outside code fences, with its mark, or null when there is none. */
function findTaskLine(lines: readonly string[], id: string): { at: number; mark: string } | null {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const task = new RegExp('^(\\s*)- \\[([ xX])\\] \\*\\*' + escaped + '(?=\\*\\*|\\s|[—–-])')
  let fence: string | null = null

  for (const [at, line] of lines.entries()) {
    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line)?.[1]

      if (close !== undefined && close[0] === fence[0] && close.length >= fence.length) fence = null

      continue
    }

    const opened = FENCE_OPEN.exec(line)?.[1]

    if (opened !== undefined) {
      fence = opened

      continue
    }

    const found = task.exec(line)

    if (found !== null) return { at, mark: found[2] ?? ' ' }
  }

  return null
}

/** Ticks the task or step `id` in a plan's text, and says why it cannot when it is missing, already done or still has open steps. */
export function tickTask(text: string, id: string): TickResult {
  const lines = text.split('\n')
  const found = findTaskLine(lines, id)

  if (found === null) return { kind: 'missing' }

  if (found.mark !== ' ') return { kind: 'already' }

  const steps = parsePlan('', text).tasks.filter(task => task.parent === id && !task.done).map(task => task.id)

  if (steps.length > 0) return { kind: 'open-steps', steps }

  lines[found.at] = (lines[found.at] ?? '').replace('- [ ]', '- [x]')

  return { kind: 'ticked', text: lines.join('\n') }
}
