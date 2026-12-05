import type { EngineInterface } from 'claude-code'

import { readText } from './cli'
import type { Checkout, PlanProgress } from './state'
import { board, isInside, repaint } from './state'

const PLANS_DIR = 'docs/plans'
const TASK = /^\s*- \[([ xX])\] \*\*/gm

function progressOf(slug: string, text: string): PlanProgress {
  const marks = [...text.matchAll(TASK)].map(match => match[1])

  return {
    slug,
    done: marks.filter(mark => mark !== ' ').length,
    total: marks.length,
  }
}

async function findPlan($: EngineInterface, root: string, branch: string | null): Promise<PlanProgress | null> {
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

    if (text !== null && text.includes(marker)) return progressOf(slug, text)
  }

  return null
}

async function readCheckout(
  $: EngineInterface,
  path: string,
  branch: string | null,
  cwd: string,
): Promise<Checkout> {
  const status = await $.vcs.status({ path }).catch(() => null)
  const isRead = status !== null && status.unknown === undefined

  return {
    path,
    branch,
    head: await readText($, ['git', 'rev-parse', 'HEAD'], path),
    isCurrent: isInside(cwd, path),
    changed: isRead ? status.changes.length : 0,
    unpushed: isRead ? status.unpublished : 0,
    plan: await findPlan($, path, branch),
  }
}

export async function refreshLocal($: EngineInterface) {
  const cwd = await $.session.cwd()
  const copies = await $.vcs.list({ path: cwd }).catch(() => [])

  board.checkouts = await Promise.all(
    copies.map(copy => readCheckout($, copy.path, copy.branch ?? null, cwd)),
  )
  repaint($)
}
