import type { EngineInterface } from 'claude-code'

import { folded } from '../one-line'

const PLAN_FILE = /\/docs\/plans\/[^/]+\/plan\.md$/
const PLAN_OR_DRAFT = /\/(docs\/plans|\.tasks\/drafts)\/[^/]+\/plan\.md$/iu
const PLAN_NAME = 'plan.md'
const PLAN_DEPTH = 4
const HOME = '~/'

/** An absolute path with its `.` and `..` segments and repeated slashes collapsed; `..` at the root stays at the root. */
export function collapsePath(path: string): string {
  const kept: string[] = []

  for (const part of path.split('/')) {
    if (part === '..') kept.pop()
    else if (part !== '' && part !== '.') kept.push(part)
  }

  return `/${kept.join('/')}`
}

/** The file a Write or Edit of this path opens: those tools trim the path and resolve `~/` and relative paths, so a check of the raw text would look at another file. */
export async function writtenPath($: EngineInterface, named: string): Promise<string> {
  const path = named.trim()

  if (path.startsWith(HOME)) return collapsePath(`${(await $.env.get('HOME')) ?? ''}/${path.slice(HOME.length)}`)

  return collapsePath(path.startsWith('/') ? path : `${await $.session.cwd()}/${path}`)
}

/** Whether the file a Write or Edit of this path opens is named `plan.md`, as every plan is, in any case. */
export function isPlanNamed(path: string): boolean {
  return folded(collapsePath(path.trim())).endsWith(`/${PLAN_NAME}`)
}

/** Where the draft of a plan is written: `.tasks/drafts/<slug>/plan.md` of the base checkout, which git never sees. */
export function draftPath(repo: string, slug: string): string {
  return `${repo}/.tasks/drafts/${slug}/plan.md`
}

/** Whether a path ends in the plan's `docs/plans/<slug>/plan.md`, in any case. */
export function isCopyPath(path: string, slug: string): boolean {
  return folded(path.split('/').slice(-PLAN_DEPTH).join('/')) === folded(`docs/plans/${slug}/${PLAN_NAME}`)
}

/** The folder a plan's `docs/plans/<slug>/plan.md` or a draft's `.tasks/drafts/<slug>/plan.md` sits in, its checkout; null for a path that ends otherwise. */
export function checkoutOf(path: string): string | null {
  return PLAN_OR_DRAFT.test(path) ? path.split('/').slice(0, -PLAN_DEPTH).join('/') : null
}

/** Whether a collapsed path is `<checkout>/docs/plans/<slug>/plan.md`. */
export function isPlanIn(path: string, checkout: string): boolean {
  return path.startsWith(checkout) && PLAN_FILE.exec(path)?.index === checkout.length
}
