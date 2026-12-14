import type { EngineInterface } from 'claude-code'

import { CliError, runChecked } from '../cli'
import { messageOf } from '../errors'
import { ORIGIN_REFS } from '../ship/facts'
import type { PlanItem } from './model'

const TIMEOUT_MS = 20_000
const NOT_FOUND_EXIT = 1

/** What a read-only git command prints, trimmed, or null when it exits 1 with nothing on stderr (the ref or path asked for is not there). Any other failure rejects with a CliError naming the command, the repository and the reason, so a repository git cannot read is not taken for one with nothing to find. */
async function lookUp($: EngineInterface, repo: string, argv: readonly string[]): Promise<string | null> {
  const command = `git could not look for ${argv.slice(1).join(' ')} in ${repo}`
  let found

  try {
    found = await $.process.run(argv, { cwd: repo, timeoutMs: TIMEOUT_MS })
  } catch (error) {
    throw new CliError(command, messageOf(error))
  }

  if (found.exitCode === NOT_FOUND_EXIT && found.stderr.trim() === '') return null

  if (found.exitCode !== 0) throw new CliError(command, found.stderr.trim().split('\n')[0] || `exit ${found.exitCode}`)

  return found.stdout.trim()
}

/** The text of a plan as the remote-tracking branch of a base holds it, or null when that ref or that path is not there. Any other failure of git rejects, so a repository git cannot read is not taken for one with nothing merged. */
async function planAt($: EngineInterface, repo: string, base: string, slug: string): Promise<string | null> {
  const blob = await lookUp($, repo, ['git', 'rev-parse', '--verify', '--quiet', `${ORIGIN_REFS}${base}:docs/plans/${slug}/plan.md`])

  return blob === null ? null : runChecked($, ['git', 'cat-file', 'blob', blob], repo)
}

/** The default branch of `origin` as this clone knows it; null when it has no `origin/HEAD`. Unlike `defaultBranchOf`, any other failure of git rejects, so a git that cannot be asked is not taken for a clone with no default branch. */
async function defaultBranchIn($: EngineInterface, repo: string): Promise<string | null> {
  const ref = await lookUp($, repo, ['git', 'symbolic-ref', '--quiet', `${ORIGIN_REFS}HEAD`])

  return ref !== null && ref.startsWith(ORIGIN_REFS) ? ref.slice(ORIGIN_REFS.length) : null
}

/** The plan of an approved plan item as the remote-tracking branches of origin's default branch and of each stack's base hold it, each ref once: what has been merged. What the default branch holds as ticked is merged whatever the bases are, so it counts even when a base was pruned; with no default branch known, only the bases count. None for a plan not approved yet, a base that is a branch of the plan itself (a push fills its ref, which merges nothing), a ref origin lacks, and a ref that has not got the plan. Rejects when git fails otherwise. */
export async function mergedTexts($: EngineInterface, repo: string, { slug, stacks, approved }: PlanItem): Promise<string[]> {
  if (approved === null) return []

  const own = new Set(stacks.flatMap(stack => stack.branches.map(branch => branch.name)))
  const bases = stacks.map(stack => stack.base).filter(base => !own.has(base))
  const defaultBranch = await defaultBranchIn($, repo)
  const refs = [...new Set(defaultBranch === null ? bases : [defaultBranch, ...bases])]
  const found = await Promise.all(refs.map(ref => planAt($, repo, ref, slug)))

  return found.filter(text => text !== null)
}
