import type { EngineInterface } from 'claude-code'

import type { PlanProgress, PlanTask, Tier } from './state'

const PLANS_DIR = 'docs/plans'
const TASK_LINE = /^\s*- \[([ xX])\] \*\*(.+?)\*\*(.*)$/gm
const ID_AND_TITLE = /^(T\d+)\s*[—–-]\s*(.+)$/
const TIER = /\btier:\s*(junior|standard|senior)\b/
const DEPENDS = /\bdepends on:\s*([T\d,\s]+)/
const QUESTIONS = /^## Open questions\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m
const BULLET = /^\s*(?:[-*]|\d+\.)\s+(.+)$/
const SETTLED = /^none\.?$|answered:|^~~/i

function readTask(mark: string, head: string, rest: string): PlanTask {
  const named = ID_AND_TITLE.exec(head.trim())
  const dependsOn = DEPENDS.exec(rest)?.[1]?.match(/T\d+/g) ?? []

  return {
    id: named?.[1] ?? head.trim(),
    title: named?.[2]?.trim() ?? '',
    done: mark !== ' ',
    tier: (TIER.exec(rest)?.[1] as Tier | undefined) ?? 'standard',
    dependsOn,
  }
}

/** The bullets under `## Open questions` that are neither "None", struck through, nor marked `Answered:`. */
export function openQuestions(text: string): string[] {
  const section = QUESTIONS.exec(text)?.[1] ?? ''

  return section
    .split('\n')
    .map(line => BULLET.exec(line)?.[1]?.trim() ?? null)
    .filter((line): line is string => line !== null && !SETTLED.test(line))
}

export function parsePlan(slug: string, text: string): PlanProgress {
  const tasks = [...text.matchAll(TASK_LINE)].map(([, mark = ' ', head = '', rest = '']) => readTask(mark, head, rest))

  return { slug, done: tasks.filter(task => task.done).length, total: tasks.length, tasks, questions: openQuestions(text) }
}

/** The newest plan under `docs/plans/` whose `**Branch:**` line names the branch. */
export async function findPlan($: EngineInterface, root: string, branch: string | null): Promise<PlanProgress | null> {
  const dir = `${root}/${PLANS_DIR}`
  const marker = `**Branch:** ${branch}`
  const entries = branch === null ? [] : await $.fs.list(dir).catch(() => [])
  const slugs = entries
    .filter(entry => entry.kind === 'dir')
    .map(entry => entry.name)
    .sort()
    .reverse()

  for (const slug of slugs) {
    const text = await $.fs.read(`${dir}/${slug}/plan.md`).catch(() => null)

    if (text !== null && text.includes(marker)) return parsePlan(slug, text)
  }

  return null
}
