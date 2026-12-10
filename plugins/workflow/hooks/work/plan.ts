import type { EngineInterface } from 'claude-code'

import type { PlanProgress, PlanTask, Tier } from './state'

const PLANS_DIR = 'docs/plans'
const TASK_LINE = /^\s*- \[([ xX])\] \*\*(.+?)\*\*(.*)$/gm
const ID_AND_TITLE = /^(T\d+)\s*[—–-]\s*(.+)$/
const TIER = /\btier:\s*(junior|standard|senior)\b/
const DEPENDS = /\bdepends on:\s*([T\d,\s]+)/
const QUESTIONS = /^## Open questions\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m
const BULLET = /^(\s*)(?:[-*]|\d+\.)\s+(.+)$/
const SETTLED = /^none\.?$|answered:|^~~/i
const FENCED = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\S\n]*$|(?![\s\S]))/gm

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

/** The plan without its fenced code blocks, whose examples are neither questions nor tasks. */
function prose(text: string): string {
  return text.replace(FENCED, '')
}

/** Each bullet of a section as one line, with the indented lines below it (wrapped text, nested lists) joined on. */
function bullets(section: string): string[] {
  const found: string[][] = []
  let indent: number | null = null
  let isOpen = false

  for (const line of section.split('\n')) {
    const bullet = BULLET.exec(line)
    const depth = line.length - line.trimStart().length

    if (bullet !== null && (indent === null || (bullet[1]?.length ?? 0) <= indent)) {
      indent = bullet[1]?.length ?? 0
      isOpen = true
      found.push([bullet[2] ?? ''])
    } else if (isOpen && line.trim() !== '') {
      isOpen = depth > (indent ?? 0)

      if (isOpen) found[found.length - 1]?.push(line)
    }
  }

  return found.map(lines => lines.map(line => line.trim()).join(' '))
}

/** The bullets under `## Open questions` that are neither "None", struck through, nor marked `Answered:`. */
export function openQuestions(text: string): string[] {
  const section = QUESTIONS.exec(prose(text))?.[1] ?? ''

  return bullets(section).filter(question => !SETTLED.test(question))
}

export function parsePlan(slug: string, text: string): PlanProgress {
  const tasks = [...prose(text).matchAll(TASK_LINE)].map(([, mark = ' ', head = '', rest = '']) => readTask(mark, head, rest))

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
