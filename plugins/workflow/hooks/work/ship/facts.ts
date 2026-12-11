import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { readReviewFile } from '../findings/model'
import { branchOf, rootOf } from '../findings/report'
import { readOrigin, reachHost } from '../forge'
import { parseOrigin, type Origin } from '../origin'
import { readForgejo } from '../forgejo'
import { gateDigestIn } from '../gate/digest'
import { repoOf } from '../gate/tool'
import { readGitHub } from '../github'
import { capture, captureLine, foreignWorktree, headOf, readJson, recordsDir } from '../record-files'
import { FINGERPRINT_PATHS, readRecords } from '../records'
import { isImplementer } from '../runs'
import { countCodeLines } from './lines'
import type { BodyFacts, Refusal, ShipFacts, ShipInput } from './model'

const ORIGIN_PREFIX = 'origin/'
const STATUS_FAILED = '(git status failed)'

/** The lines of a command's output, none of them trimmed, since `git status` puts meaning in its leading spaces. */
function linesOf(output: string): string[] {
  return output.split('\n').filter(line => line !== '')
}

async function dirtyPaths($: EngineInterface, worktree: string): Promise<string[]> {
  const status = await capture($, ['git', 'status', '--porcelain', ...FINGERPRINT_PATHS], worktree)

  return status === null ? [STATUS_FAILED] : linesOf(status).map(line => line.slice(3))
}

async function defaultBranchOf($: EngineInterface, worktree: string): Promise<string | null> {
  const ref = await captureLine($, ['git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], worktree)

  if (ref === null) return null

  return ref.startsWith(ORIGIN_PREFIX) ? ref.slice(ORIGIN_PREFIX.length) : ref
}

async function aheadOf($: EngineInterface, worktree: string, base: string): Promise<number | null> {
  const counted = await captureLine($, ['git', 'rev-list', '--count', `${ORIGIN_PREFIX}${base}..HEAD`], worktree)
  const ahead = Number(counted)

  return counted === null || !Number.isInteger(ahead) ? null : ahead
}

/** Every address `git push origin` goes to; null when git could not list them or one is no repository address. */
async function pushOriginsOf($: EngineInterface, worktree: string): Promise<Origin[] | null> {
  const urls = await captureLine($, ['git', 'remote', 'get-url', '--push', '--all', 'origin'], worktree)
  const origins = urls === null ? [] : linesOf(urls).map(url => parseOrigin(url))

  return origins.length === 0 || origins.some(origin => origin === null) ? null : origins.filter((origin): origin is Origin => origin !== null)
}

/** Whether `origin/<base>` names a commit; `git diff` failing on a base that exists is another matter. */
async function hasBaseOf($: EngineInterface, worktree: string, base: string): Promise<boolean> {
  return (await captureLine($, ['git', 'rev-parse', '--verify', '--quiet', `${ORIGIN_PREFIX}${base}^{commit}`], worktree)) !== null
}

async function pullsOf(
  $: EngineInterface,
  facts: { origin: ShipFacts['origin']; forge: ShipFacts['forge'] },
  branch: string,
  head: string,
  base: string,
): Promise<ShipFacts['pulls']> {
  const { origin, forge } = facts

  if (origin === null || forge === null) return []

  try {
    return forge.kind === 'github'
      ? await readGitHub($, origin)
      : await readForgejo($, origin, forge.login, [{ name: branch, head }, { name: base, head: null }])
  } catch (error) {
    return { error: messageOf(error) }
  }
}

/**
 * Everything `open_pr` reads about a worktree: the facts, or the refusal that comes before the
 * checks (not a worktree, another repository, a detached HEAD, a HEAD git cannot read). The gate
 * counts only while its `gate.json` digest is the one the mod's store holds now.
 */
export async function readShipFacts($: EngineInterface, input: ShipInput, agentId: string | undefined): Promise<ShipFacts | Refusal> {
  const worktree = await rootOf($, input.worktree)

  if (worktree === null) return { kind: 'not-a-worktree', path: input.worktree }

  const foreign = await foreignWorktree($, worktree)
  const listed = foreign === null ? await repoOf($, worktree) : { reason: foreign }

  if ('reason' in listed) return { kind: 'elsewhere', reason: listed.reason }

  const branch = await branchOf($, worktree)

  if (branch === null) return { kind: 'detached' }

  const head = await headOf($, worktree)

  if (head === null) return { kind: 'elsewhere', reason: `git could not read the HEAD of ${worktree}.` }

  const records = await readRecords($, worktree, branch, head)
  const isWritten = records.gate !== null && records.gate.digest === (await gateDigestIn($, listed.repo, branch))
  const review = readReviewFile(await readJson($, `${recordsDir(worktree, branch)}/review.json`))
  const origin = await readOrigin($, worktree)
  const forge = origin === null ? null : await reachHost($, origin.host)
  const range = `${ORIGIN_PREFIX}${input.base}`
  const hasBase = await hasBaseOf($, worktree, input.base)

  return {
    input,
    worktree,
    branch,
    head,
    defaultBranch: await defaultBranchOf($, worktree),
    dirty: await dirtyPaths($, worktree),
    gate: isWritten ? records.gate : null,
    review,
    origin,
    pushOrigins: await pushOriginsOf($, worktree),
    forge,
    pulls: await pullsOf($, { origin, forge }, branch, head, input.base),
    hasBase,
    numstat: !hasBase ? null : await capture($, ['git', 'diff', '--numstat', '-M', `${range}...HEAD`], worktree),
    ahead: await aheadOf($, worktree, input.base),
    byImplementer: agentId !== undefined && (await isImplementer($, agentId)),
  }
}

/** What the pull request body is built from: the review as far as the gate's state still describes it, the gate's rows and the code-line count. */
export function bodyFactsOf(facts: ShipFacts): BodyFacts {
  const { review, gate, input, defaultBranch } = facts
  const isReviewCurrent = review !== null && gate !== null && review.head === gate.head && review.fingerprint === gate.fingerprint

  return {
    input,
    tools: review?.tools ?? [],
    results: review?.results ?? [],
    isReviewCurrent,
    rows: gate?.rows ?? [],
    lines: countCodeLines(facts.numstat ?? ''),
    isIntoDefault: defaultBranch === null || defaultBranch === input.base,
  }
}
