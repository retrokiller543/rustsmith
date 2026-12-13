import type { Decision } from '../decisions'
import { reviewKey } from '../decisions'
import { hasSameText } from '../gate/match'
import { type GateFinding, findingText, sameFinding, where } from '../gate/model'
import type { GateRow, ResultStatus, ReviewResult } from '../records'
import { countOf, isReadableVersion, isTooLong, MAX_FIX_LINES, readWholeResult, RECORD_VERSION, STATUSES } from '../records'

/** How a verification tool fared: it ran, it could not run, or the project has none. */
export type ToolStatus = 'ran' | 'failed-to-run' | 'absent'

/** One verification tool of a review, as `review.json` lists it. */
export type ToolRun = { name: string; command: string | null; status: ToolStatus; text: string | null }

/**
 * One call of `report_findings`: the lines it reports, the tools it ran, and which worktree it is
 * about. `longFixes` names the findings whose fix was left out for its length.
 */
export type Report = { results: ReviewResult[]; tools: ToolRun[]; worktree: string | null; scope: string | null; longFixes: string[] }

/** `review.json` as the mod writes it. */
export type ReviewFile = {
  version: typeof RECORD_VERSION
  branch: string | null
  head: string
  fingerprint: string
  at: string
  scope: string
  verdict: 'clear' | 'failing' | 'empty'
  results: ReviewResult[]
  tools: ToolRun[]
}

const TOOL_STATUSES: readonly ToolStatus[] = ['ran', 'failed-to-run', 'absent']
const DEFAULT_SCOPE = 'working tree'

/** What the `report_findings` tool takes. */
export const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      description: 'One entry per rule or tool finding you checked, passes included',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Rule ID (GENERAL-2, RUST-8, P3), a labelled rule, or tool:<name> lint id' },
          status: { type: 'string', enum: [...STATUSES], description: 'not-applicable: the rule has nothing to check in this change' },
          file: { type: 'string' },
          line: { type: 'integer' },
          summary: {
            type: 'string',
            description: 'One line, at most 60 characters: the problem alone, no fix and no reasoning, e.g. "question text written to the file unescaped"',
          },
          text: { type: 'string', description: 'For fail: what is wrong and the concrete fix. For manual: the question a person must decide' },
          fix: { type: 'string', description: `Optional: the fix as one unified-diff hunk of at most ${MAX_FIX_LINES} lines; a longer one is left out` },
          by: { type: 'string', description: 'Only for tool findings: tool:<name>' },
        },
        required: ['id', 'status'],
      },
    },
    tools: {
      type: 'array',
      description: 'Verification tools the review ran (orchestrator only)',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          command: { type: 'string' },
          status: { type: 'string', enum: [...TOOL_STATUSES] },
          text: { type: 'string' },
        },
        required: ['name', 'status'],
      },
    },
    worktree: { type: 'string', description: 'The worktree path reviewed, when it is not the current directory' },
    scope: { type: 'string', description: 'working tree, commits <base>..<head>, or branch since <base>' },
  },
  required: ['findings'],
} as const

function readTool(raw: unknown): ToolRun | null {
  const tool = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null
  const status = TOOL_STATUSES.find(known => known === tool?.status)

  if (tool === null || typeof tool.name !== 'string' || status === undefined) return null

  return {
    name: tool.name,
    command: typeof tool.command === 'string' ? tool.command : null,
    status,
    text: typeof tool.text === 'string' ? tool.text : null,
  }
}

/** Reads the tool's input; each finding without its own `by` is credited to `by`, and a fix that is too long is left out and named in `longFixes`. */
export function readReport(input: Record<string, unknown>, by: string): Report {
  const findings = Array.isArray(input.findings) ? input.findings : []
  const read = findings
    .map(readWholeResult)
    .filter(result => result !== null)
    .map(result => (result.by === '' ? { ...result, by } : result))
  const results = read.map(result => (isTooLong(result) ? { ...result, fix: '', isFixLong: true } : result))

  return {
    results,
    longFixes: read.filter(isTooLong).map(result => `${result.id}${where(result)}`),
    tools: Array.isArray(input.tools) ? input.tools.map(readTool).filter(tool => tool !== null) : [],
    worktree: typeof input.worktree === 'string' && input.worktree !== '' ? input.worktree : null,
    scope: typeof input.scope === 'string' && input.scope !== '' ? input.scope : null,
  }
}

/** A review line as the manual finding the ledger and Needs you know it by. */
function manualOf({ id, file, line, text }: Pick<ReviewResult, 'id' | 'file' | 'line' | 'text'>): GateFinding {
  return { rule: id, file, line, status: 'manual', text }
}

/** The one-line finding of a review line as a manual one: what a decision and a gate row of it are matched by. */
export function manualFinding(result: Pick<ReviewResult, 'id' | 'file' | 'line' | 'text'>): string {
  return findingText(manualOf(result))
}

/**
 * The review line that stands for a gate row: of its rule and file (`sameFinding`), and of the
 * text the row was opened with when exactly one has it, else the only line of that rule and file.
 * Null when none can be told to stand for it.
 */
function standingFor(row: Pick<GateRow, 'rule' | 'file' | 'finding'>, results: readonly ReviewResult[]): ReviewResult | null {
  const same = results.filter(result => sameFinding(row, result.id, result.file))
  const equal = same.filter(result => hasSameText(row, manualOf(result)))
  const standing = equal.length > 0 ? equal : same

  return standing.length === 1 ? (standing[0] ?? null) : null
}

/** The fix of the review line that stands for a gate row (`standingFor`); empty when none does, or its fix is empty. */
export function fixFor(row: Pick<GateRow, 'rule' | 'file' | 'finding'>, results: readonly ReviewResult[]): string {
  return standingFor(row, results)?.fix ?? ''
}

/** Whether the review line that stands for a gate row (`standingFor`) had a fix that was left out for its length. */
export function isFixLongFor(row: Pick<GateRow, 'rule' | 'file' | 'finding'>, results: readonly ReviewResult[]): boolean {
  return standingFor(row, results)?.isFixLong ?? false
}

/** Whether the person answered this manual finding: a decision of its rule and file whose question is the finding's text or its whole one-line finding. */
export function isDecided(result: ReviewResult, decisions: readonly Decision[]): boolean {
  const finding = manualFinding(result)

  return decisions.some(decision => decision.key === reviewKey(result.id, result.file) && (decision.question === result.text || decision.question === finding))
}

function isOpen(result: ReviewResult, decisions: readonly Decision[]): boolean {
  if (result.status === 'manual') return !isDecided(result, decisions)

  return result.status === 'fail' || result.status === 'not-checked'
}

function verdictOf(results: readonly ReviewResult[], tools: readonly ToolRun[], decisions: readonly Decision[]): ReviewFile['verdict'] {
  if (results.length === 0 && tools.length === 0) return 'empty'

  const isFailing = results.some(result => isOpen(result, decisions)) || tools.some(tool => tool.status === 'failed-to-run')

  return isFailing ? 'failing' : 'clear'
}

/** The worktree state a review describes. */
export type ReviewState = { branch: string | null; head: string; fingerprint: string; at: string }

/**
 * Folds a report into the last review of the same worktree state: each reporter's lines and each
 * tool replace their earlier ones, so parallel reviewers build one record. A record of another
 * state is dropped.
 */
export function mergeReview(previous: ReviewFile | null, report: Report, state: ReviewState, decisions: readonly Decision[]): ReviewFile {
  const isSameState = previous !== null && previous.head === state.head && previous.fingerprint === state.fingerprint
  const base = isSameState ? previous : null
  const reporters = new Set(report.results.map(result => result.by))
  const reportedTools = new Set(report.tools.map(tool => tool.name))
  const results = [...(base?.results ?? []).filter(result => !reporters.has(result.by)), ...report.results]
  const tools = [...(base?.tools ?? []).filter(tool => !reportedTools.has(tool.name)), ...report.tools]

  return {
    version: RECORD_VERSION,
    ...state,
    scope: report.scope ?? base?.scope ?? DEFAULT_SCOPE,
    verdict: verdictOf(results, tools, decisions),
    results,
    tools,
  }
}

export function readReviewFile(raw: unknown): ReviewFile | null {
  const file = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null

  if (file === null || !isReadableVersion(file.version) || typeof file.head !== 'string' || typeof file.fingerprint !== 'string') return null

  const report = readReport({ findings: [], tools: file.tools }, '')
  const results = (Array.isArray(file.results) ? file.results : []).map(readWholeResult).filter(result => result !== null)

  return {
    version: RECORD_VERSION,
    branch: typeof file.branch === 'string' ? file.branch : null,
    head: file.head,
    fingerprint: file.fingerprint,
    at: typeof file.at === 'string' ? file.at : '',
    scope: typeof file.scope === 'string' ? file.scope : DEFAULT_SCOPE,
    verdict: 'empty',
    results,
    tools: report.tools,
  }
}

function line(result: ReviewResult): string {
  return `- ${result.id}${where(result)}${result.text === '' ? '' : ` — ${result.text}`}`
}

/**
 * What the orchestrator gets instead of a reviewer's own report: what to fix, what was not
 * checked, and the questions waiting on the user, listed so the lead knows what waits; the
 * user answers them.
 */
export function workOrder(by: string, branch: string | null, results: readonly ReviewResult[], decisions: readonly Decision[]): string {
  const failing = results.filter(result => result.status === 'fail')
  const unchecked = results.filter(result => result.status === 'not-checked')
  const waiting = results.filter(result => result.status === 'manual' && !isDecided(result, decisions))
  const summary = `${by} reviewed ${branch ?? 'the worktree'}: ${failing.length} to fix, ${countOf(results, 'pass')} pass.`
  const sections = [
    summary,
    failing.length > 0 ? ['Fix these:', ...failing.map(line)].join('\n') : 'Nothing to fix.',
    unchecked.length > 0 ? ['Not checked:', ...unchecked.map(line)].join('\n') : null,
    waiting.length > 0
      ? [
          'Questions for the user (already in their Needs you tab; their answers arrive as one message, do not ask them yourself):',
          ...waiting.map(line),
          'The Review step stays open until the answers arrive.',
        ].join('\n')
      : null,
  ]

  return sections.filter(section => section !== null).join('\n\n')
}
