import type { BranchPullRequest } from '../cli'
import type { ReviewFile, ToolRun } from '../findings/model'
import type { Reachable } from '../forge'
import { oneLine } from '../one-line'
import type { Origin } from '../origin'
import type { Freshness, GateRecord, GateRow, GateState, ReviewResult } from '../records'

/** One acceptance criterion of the pull request: met or not, and how. */
export type Criterion = { text: string; isMet: boolean; how: string }

/** What the lead passes to `open_pr`, read, checked and made one line per field. */
export type ShipInput = {
  worktree: string
  title: string
  why: string
  changes: string[]
  criteria: Criterion[]
  notes: string[]
  issues: { closes: string[]; refs: string[] }
  base: string
  isDraft: boolean
}

/** Changed code lines against the base, without Markdown, docs, tests, snapshots and lockfiles. */
export type CodeLines = { added: number; deleted: number; files: number }

/** Everything `open_pr` reads about a worktree before deciding. */
export type ShipFacts = {
  input: ShipInput
  worktree: string
  branch: string
  head: string
  defaultBranch: string | null
  /** Paths `git status --porcelain` lists, `.tasks/` left out. */
  dirty: string[]
  /** The gate whose `gate.json` digest matches the mod's store, with its freshness; null for none and for any other `gate.json`. */
  gate: (GateRecord & { freshness: Freshness }) | null
  review: ReviewFile | null
  origin: Origin | null
  /** Every repository `git push origin` goes to, which `remote.origin.pushurl` and `pushInsteadOf` can make others than `origin`; null when git could not name them. */
  pushOrigins: Origin[] | null
  forge: Reachable | null
  pulls: BranchPullRequest[] | { error: string }
  /** Whether `origin/<base>` names a commit. */
  hasBase: boolean
  /** `git diff --numstat -M origin/<base>...HEAD`; null when it was not run or failed. */
  numstat: string | null
  /** Commits on HEAD that origin/<base> lacks; null when unknown. */
  ahead: number | null
  /** Whether an implementer subagent made the call. */
  byImplementer: boolean
}

/** Why `open_pr` will not open the pull request. */
export type Refusal =
  | { kind: 'not-a-worktree'; path: string }
  | { kind: 'elsewhere'; reason: string }
  | { kind: 'detached' }
  | { kind: 'implementer' }
  | { kind: 'protected-branch'; branch: string }
  | { kind: 'unknown-default' }
  | { kind: 'bad-branch'; branch: string }
  | { kind: 'dirty-tree'; files: string[] }
  | { kind: 'no-gate' }
  | { kind: 'gate-not-passed'; state: GateState }
  | { kind: 'gate-not-current'; freshness: Exclude<Freshness, 'current'> }
  | { kind: 'no-forge'; host: string | null }
  | { kind: 'push-elsewhere'; origin: string; pushes: string | null }
  | { kind: 'forge-unreadable'; message: string }
  | { kind: 'pr-exists'; number: number; url: string }
  | { kind: 'unknown-base'; base: string }
  | { kind: 'closing-text'; where: string; match: string }
  | { kind: 'diff-failed'; base: string }
  | { kind: 'no-commits'; branch: string; base: string }

/** What the pull request body is built from. */
export type BodyFacts = {
  input: ShipInput
  tools: ToolRun[]
  results: ReviewResult[]
  isReviewCurrent: boolean
  rows: GateRow[]
  lines: CodeLines
  isIntoDefault: boolean
}

/** The pull request to open, exactly as the person sees it in the ask. */
export type PullRequestDraft = { base: string; branch: string; title: string; body: string; isDraft: boolean }

/** A forge CLI call: its argv, never a shell line, and what it reads on stdin. */
export type PrCommand = { argv: string[]; stdin: string | null }

const HIDDEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/gu

/**
 * Text an agent, a record or a forge supplied, made safe for one line of the pull request body,
 * the ask or a reply: control, zero-width and bidi characters dropped, every whitespace run and
 * line break made one space, and an HTML comment opener, which would hide the rest of the
 * rendered body, written as text.
 */
export function safeLine(text: string): string {
  return oneLine(text.replace(HIDDEN, '')).replaceAll('<!--', '&lt;!--')
}

/** `text` as a CommonMark code span: made a `safeLine` first, since a character dropped after the fence was sized could join backticks into one as long, then fenced by one backtick more than its longest run, and padded with a space when it starts or ends with a backtick. */
export function codeSpan(text: string): string {
  const line = safeLine(text)
  const longest = Math.max(0, ...(line.match(/`+/g) ?? []).map(run => run.length))
  const fence = '`'.repeat(longest + 1)
  const pad = line.startsWith('`') || line.endsWith('`') ? ' ' : ''

  return `${fence}${pad}${line}${pad}${fence}`
}

const LEADING_MARKER = /^(?:[#>+*=|-]|`{3,}|~{3,})/
const LEADING_NUMBER = /^(\d+)([.)])/

/**
 * Agent text for the pull request body outside a code span: `safeLine`, and every `<` written as
 * `&lt;`, since `<?`, `<![CDATA[` and `<style>` each open an HTML block that hides or strips the
 * rest of the body.
 */
export function bodyText(text: string): string {
  return safeLine(text).replaceAll('<', '&lt;')
}

/** `bodyText` for the start of a paragraph or list item, with a leading block marker (`#`, `>`, `-`, a fence, `1.`) written as text. */
export function blockText(text: string): string {
  const line = bodyText(text)
  const number = LEADING_NUMBER.exec(line)

  if (number !== null) return `${number[1]}\\${line.slice(number[1]?.length)}`

  return LEADING_MARKER.test(line) ? `\\${line}` : line
}
