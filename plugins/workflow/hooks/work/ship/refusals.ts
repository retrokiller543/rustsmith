import type { BranchPullRequest } from '../cli'
import { isOpenState } from '../items/stages'
import type { PullRequest } from '../state'
import { folded } from '../one-line'
import { originName } from '../origin'
import { closingReference, isBranchName } from './input'
import { safeLine, type Refusal, type ShipFacts } from './model'

/** The branches nobody opens a pull request from, in any case. Its twin is `PROTECTED` in plugins/forge/hooks/grants/model.ts, which refuses grants on the same branches; change both together. */
const PROTECTED = /^(main|master|develop|release\/.*)$/i

/** Why nothing is pushed or branched while origin's default branch is unknown, and what to do about it. */
export const NO_DEFAULT = 'The default branch of origin is not known here, so nobody can tell whether a branch is protected; run `git remote set-head origin --auto`.'

/** One reason to refuse, read from the facts alone; null when the facts raise none. */
type Check = (facts: ShipFacts) => Refusal | null

const CHECKS: readonly Check[] = [
  byImplementer,
  protectedBranch,
  badBranch,
  dirtyTree,
  noGate,
  gateNotPassed,
  gateNotCurrent,
  noForge,
  pushElsewhere,
  forgeUnreadable,
  prExists,
  closingText,
  unknownBase,
  diffFailed,
  noCommits,
]

export function isProtected(branch: string, defaultBranch: string | null): boolean {
  return PROTECTED.test(branch) || (defaultBranch !== null && folded(branch) === folded(defaultBranch))
}

export function openPullFor(pulls: readonly BranchPullRequest[], branch: string): PullRequest | null {
  const open = pulls
    .filter(({ branch: pullBranch, pullRequest }) => pullBranch === branch && isOpenState(pullRequest.state))
    .map(({ pullRequest }) => pullRequest)

  return open.reduce<PullRequest | null>((best, pull) => (best === null || pull.number > best.number ? pull : best), null)
}

export function refusals(facts: ShipFacts): Refusal[] {
  return CHECKS.map(check => check(facts)).filter((refusal): refusal is Refusal => refusal !== null)
}

export function refusalText(refusal: Refusal): string {
  switch (refusal.kind) {
    case 'not-a-worktree':
      return `${safeLine(refusal.path)} is not inside a git worktree; pass the worktree's absolute path.`

    case 'elsewhere':
      return safeLine(refusal.reason)

    case 'detached':
      return 'The worktree is on a detached HEAD; check out a branch first.'

    case 'implementer':
      return 'An implementer may not open a pull request; report back to the lead, who opens it.'

    case 'protected-branch':
      return `${safeLine(refusal.branch)} is a protected branch; open pull requests from a working branch (forge:git).`

    case 'unknown-default':
      return NO_DEFAULT

    case 'bad-branch':
      return `${safeLine(refusal.branch)} is not a branch name open_pr can push; rename the branch (letters, digits, ., _, / and -, starting with a letter or digit).`

    case 'dirty-tree':
      return dirtyText(refusal.files)

    case 'no-gate':
      return 'No gate written by the gate tool is recorded for this worktree (a gate.json written or edited by hand does not count); run workflow:review-gate first.'

    case 'gate-not-passed':
      return `The gate is ${safeLine(refusal.state)}, not pass; finish workflow:review-gate first.`

    case 'gate-not-current':
      return refusal.freshness === 'stale'
        ? 'The gate passed on other files than the worktree holds now; run workflow:review-gate again.'
        : 'Whether the gate still matches the worktree could not be checked; run workflow:review-gate again.'

    case 'no-forge':
      return refusal.host === null
        ? 'The worktree has no origin remote to open a pull request on.'
        : `Neither gh nor tea is logged in to ${safeLine(refusal.host)}.`

    case 'push-elsewhere':
      return `git pushes to ${refusal.pushes === null ? 'an address that could not be read' : safeLine(refusal.pushes)}, not to ${safeLine(refusal.origin)}; fix remote.origin.pushurl or url.<base>.pushInsteadOf first.`

    case 'forge-unreadable':
      return `The open pull requests could not be read (${safeLine(refusal.message)}); try again.`

    case 'pr-exists':
      return `#${refusal.number} is already open for this branch: ${safeLine(refusal.url)}`

    case 'unknown-base':
      return `origin/${safeLine(refusal.base)} does not exist; push the base branch first or name another.`

    case 'closing-text':
      return `${safeLine(refusal.where)} says "${safeLine(refusal.match)}", which would close an issue; reword it.`

    case 'diff-failed':
      return `git diff against origin/${safeLine(refusal.base)} failed; try again.`

    case 'no-commits':
      return `${safeLine(refusal.branch)} has no commits that origin/${safeLine(refusal.base)} lacks.`
  }
}

function dirtyText(files: string[]): string {
  const shown = files.slice(0, 5).map(file => safeLine(file)).join(', ')
  const more = files.length > 5 ? ` and ${files.length - 5} more` : ''

  return `The worktree has uncommitted changes (${shown}${more}); commit them first: open_pr never commits.`
}

function byImplementer(facts: ShipFacts): Refusal | null {
  return facts.byImplementer ? { kind: 'implementer' } : null
}

function protectedBranch(facts: ShipFacts): Refusal | null {
  if (isProtected(facts.branch, facts.defaultBranch)) return { kind: 'protected-branch', branch: facts.branch }

  return facts.defaultBranch === null ? { kind: 'unknown-default' } : null
}

function badBranch(facts: ShipFacts): Refusal | null {
  return isBranchName(facts.branch) ? null : { kind: 'bad-branch', branch: facts.branch }
}

function dirtyTree(facts: ShipFacts): Refusal | null {
  return facts.dirty.length > 0 ? { kind: 'dirty-tree', files: facts.dirty } : null
}

function noGate(facts: ShipFacts): Refusal | null {
  return facts.gate === null || facts.gate.kind === 'plan' ? { kind: 'no-gate' } : null
}

function gateNotPassed(facts: ShipFacts): Refusal | null {
  const gate = facts.gate

  return gate !== null && gate.kind === 'code' && gate.state !== 'pass' ? { kind: 'gate-not-passed', state: gate.state } : null
}

function gateNotCurrent(facts: ShipFacts): Refusal | null {
  const gate = facts.gate

  return gate !== null && gate.kind === 'code' && gate.state === 'pass' && gate.freshness !== 'current'
    ? { kind: 'gate-not-current', freshness: gate.freshness }
    : null
}

function noForge(facts: ShipFacts): Refusal | null {
  return facts.forge === null ? { kind: 'no-forge', host: facts.origin?.host ?? null } : null
}

function pushElsewhere(facts: ShipFacts): Refusal | null {
  const { origin, pushOrigins } = facts

  if (origin === null) return null

  const name = originName(origin)
  const elsewhere = pushOrigins?.map(originName).find(pushed => pushed.toLowerCase() !== name.toLowerCase())

  return pushOrigins !== null && pushOrigins.length > 0 && elsewhere === undefined ? null : { kind: 'push-elsewhere', origin: name, pushes: elsewhere ?? null }
}

/** Agent-written text the body quotes outside a code span: the deferred gate rows and the tools that failed to run. Free text may not close an issue. */
function closingText(facts: ShipFacts): Refusal | null {
  const rows = (facts.gate?.rows ?? []).filter(row => row.disposition === 'deferred')
  const tools = (facts.review?.tools ?? []).filter(tool => tool.status === 'failed-to-run')
  const texts: [string, string][] = [
    ...rows.flatMap((row): [string, string][] => [row.id, row.finding, row.reason].map(text => [`the deferred gate row ${row.id}`, text])),
    ...tools.map((tool): [string, string] => [`the text of tool ${tool.name}`, tool.text ?? '']),
  ]

  for (const [where, text] of texts) {
    const match = closingReference(text)

    if (match !== null) return { kind: 'closing-text', where, match }
  }

  return null
}

function forgeUnreadable(facts: ShipFacts): Refusal | null {
  return Array.isArray(facts.pulls) ? null : { kind: 'forge-unreadable', message: facts.pulls.error }
}

function prExists(facts: ShipFacts): Refusal | null {
  const pull = Array.isArray(facts.pulls) ? openPullFor(facts.pulls, facts.branch) : null

  return pull === null ? null : { kind: 'pr-exists', number: pull.number, url: pull.url }
}

function unknownBase(facts: ShipFacts): Refusal | null {
  return facts.hasBase ? null : { kind: 'unknown-base', base: facts.input.base }
}

function diffFailed(facts: ShipFacts): Refusal | null {
  return facts.hasBase && facts.numstat === null ? { kind: 'diff-failed', base: facts.input.base } : null
}

function noCommits(facts: ShipFacts): Refusal | null {
  return facts.numstat !== null && facts.ahead === 0 ? { kind: 'no-commits', branch: facts.branch, base: facts.input.base } : null
}
