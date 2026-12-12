import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { text } from '../inbox/questions'
import { refreshLocal } from '../local'
import { findPlan, plansDir } from '../plan'
import type { Checkout } from '../state'
import { checkoutAt } from '../state'
import { isPlanIn, writtenPath } from './plan-path'

const MISSING_FILE = / failed: ENOENT$/

/** The plan a tool works on: the worktree it lives in, its file as the caller named it, and the real path that file was checked at, which is the one read and written. */
export type Target = { worktree: string; planPath: string; realPath: string }

/** A tool call refused, with the reason given to the model. */
export type Denied = { deny: string }

/** The real paths of a path and of its worktree, every link followed. */
type RealPaths = { real: string; home: string }

/** What `fs.stat` answers for a path, links followed; null for a file that is gone, a failure otherwise. The engine's rejections carry no error code: a missing path is the one whose message ends in ` failed: ENOENT`. */
export async function resolved($: EngineInterface, path: string): Promise<{ realPath?: string } | null> {
  return $.fs.stat(path, { resolve: true }).catch((error: unknown) => {
    if (MISSING_FILE.test(messageOf(error))) return null

    throw error
  })
}

/** The refusal for a plan file that is not there. */
export function missing(path: string): Denied {
  return { deny: `${path} does not exist.` }
}

/** The real paths of a path and its worktree; null when the path is not there, a refusal when either has no real path. File-system failures propagate. */
async function realPaths($: EngineInterface, path: string, worktree: string): Promise<RealPaths | Denied | null> {
  const own = (await $.fs.exists(path)) ? await resolved($, path) : null
  const home = await resolved($, worktree)

  if (own === null) return null

  if (own.realPath === undefined) return { deny: `${path} could not be resolved.` }

  if (home?.realPath === undefined) return { deny: `${worktree} could not be resolved.` }

  return { real: own.realPath, home: home.realPath }
}

/** The target for a plan file in a worktree, unless its real path is not `<worktree>/docs/plans/<slug>/plan.md` of the worktree's own real path or cannot be found; null when the file is not there. */
async function confined($: EngineInterface, worktree: string, planPath: string): Promise<Target | Denied | null> {
  const paths = await realPaths($, planPath, worktree)

  if (paths === null || 'deny' in paths) return paths

  return isPlanIn(paths.real, paths.home) ? { worktree, planPath, realPath: paths.real } : { deny: `${planPath} is not a plan: a link leads it outside ${worktree}.` }
}

/** The target for a plan file in a worktree, every link followed, as `confined` finds it; a file that is not there is refused as missing. */
async function checked($: EngineInterface, worktree: string, planPath: string): Promise<Target | Denied> {
  return (await confined($, worktree, planPath)) ?? missing(planPath)
}

/**
 * Why a checked plan cannot be used after it was read: its real path, stat again with every link followed, is gone or
 * leads elsewhere, so a link was swapped in on the way; null when it still leads to itself, which keeps it where it was
 * checked, inside the worktree.
 */
export async function movedSince($: EngineInterface, target: Target): Promise<Denied | null> {
  const now = await resolved($, target.realPath)

  if (now === null) return missing(target.planPath)

  return now.realPath === target.realPath ? null : { deny: `${target.planPath} changed while it was read: it no longer leads to ${target.realPath}.` }
}

/** A checked plan's text, read at its real path; refused when that path moved while it was read. */
export async function readChecked($: EngineInterface, target: Target): Promise<string | Denied> {
  const text = await $.fs.read(target.realPath)
  const moved = await movedSince($, target)

  return moved ?? text
}

/** Why a worktree's `docs/plans` cannot be listed: it, or the worktree, has no real path, or a link leads it out of the worktree's own real path; null when it is the worktree's own, or not there. */
async function plansRefusal($: EngineInterface, worktree: string): Promise<Denied | null> {
  const dir = plansDir(worktree)
  const paths = await realPaths($, dir, worktree)

  if (paths === null || 'deny' in paths) return paths

  return paths.real === plansDir(paths.home) ? null : { deny: `${dir} is not the worktree's own: a link leads it outside ${worktree}.` }
}

/**
 * A candidate plan's text for `findPlan`, read only at its checked real path; null for one that is not there, and for
 * one refused, whose refusal goes to `refusals`. A candidate whose check or read fails with an error is passed over,
 * as the sidebar passes over a plan it cannot read: a newer plan, perhaps of another branch, must not block an older
 * one that names this branch, and no text of it is used.
 */
async function confinedText($: EngineInterface, worktree: string, path: string, refusals: Denied[]): Promise<string | null> {
  const target = await confined($, worktree, path).catch(() => null)
  const text = target === null || 'deny' in target ? target : await readChecked($, target).catch(() => null)

  if (text !== null && typeof text !== 'string') refusals.push(text)

  return typeof text === 'string' ? text : null
}

/**
 * The plan of a worktree's branch. Its `docs/plans` must be the worktree's own before it is listed and after the
 * candidates are read; each candidate is read only through its checked real path, and one refused is passed over, its
 * refusal the answer when no other plan names the branch.
 */
async function branchPlan($: EngineInterface, checkout: Checkout): Promise<Target | Denied> {
  const before = await plansRefusal($, checkout.path)
  const refusals: Denied[] = []

  if (before !== null) return before

  const plan = await findPlan($, checkout.path, checkout.branch, path => confinedText($, checkout.path, path, refusals))
  const after = await plansRefusal($, checkout.path)

  if (after !== null) return after

  if (plan === null) return refusals[0] ?? { deny: `No plan under ${plansDir(checkout.path)}/ names the branch ${checkout.branch ?? '(detached HEAD)'}.` }

  return checked($, checkout.path, `${plansDir(checkout.path)}/${plan.slug}/plan.md`)
}

/** Whether a call names the plan it works on, by `plan` or by `worktree`; a field left empty or blank names nothing. */
export function namesPlan(input: Record<string, unknown>): boolean {
  return text(input.plan) !== '' || text(input.worktree) !== ''
}

/** The checkout at a path, once the session has read the worktrees if it did not know it; null when it is none. */
export async function knownCheckout($: EngineInterface, path: string) {
  return checkoutAt(path) ?? (await refreshLocal($), checkoutAt(path))
}

/** Finds the plan from the path given, or from the worktree whose branch a plan names; why it cannot when it cannot. */
export async function resolvePlan($: EngineInterface, input: Record<string, unknown>, tool: string): Promise<Target | Denied> {
  const named = text(input.plan)
  const root = text(input.worktree)

  if (named !== '') {
    const planPath = await writtenPath($, named)
    const home = await knownCheckout($, planPath)

    return home !== null && isPlanIn(planPath, home.path) ? checked($, home.path, planPath) : { deny: `${planPath} is not a plan: it is not <worktree>/docs/plans/<slug>/plan.md in a worktree this session knows.` }
  }

  if (root === '') return { deny: `${tool} needs plan (the plan.md path) or worktree.` }

  const checkout = await knownCheckout($, root)

  return checkout === null ? { deny: `${root} is not a known worktree.` } : branchPlan($, checkout)
}
