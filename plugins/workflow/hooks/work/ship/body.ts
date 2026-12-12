import type { ToolRun } from '../findings/model'
import type { Reachable } from '../forge'
import { originName, type Origin } from '../origin'
import type { GateRow, ReviewResult, ResultStatus } from '../records'
import type { BodyFacts, CodeLines, Criterion, PullRequestDraft, ShipInput } from './model'
import { blockText, bodyText, safeLine } from './model'

const RULE_ID = /^([A-Z][A-Z0-9]*)-\d+$/
const PROJECT_ID = /^P\d+$/
const RESULT_LABELS: Record<ResultStatus, string> = {
  pass: 'pass',
  fail: 'fail',
  manual: 'manual',
  'not-checked': 'not checked',
  'not-applicable': 'not applicable',
}

export function buildBody(facts: BodyFacts): string {
  const { input, tools, results, isReviewCurrent, rows, lines, isIntoDefault } = facts
  const sections = [
    `## What and why\n${blockText(input.why)}`,
    withHeading('## Changes', [...input.changes.map(change => `- ${blockText(change)}`), sizeLine(lines)]),
    withHeading('## Acceptance criteria', input.criteria.map(criterionLine)),
    withHeading('## Verification', [...evidenceLines(tools, results, isReviewCurrent), gateLine(rows)]),
    withHeading('## Notes', notesLines(input, rows, isIntoDefault)),
    issueLines(input),
  ]

  return sections.filter((section): section is string => section !== null).join('\n\n')
}

export function askText(forge: Reachable, origin: Origin, pr: PullRequestDraft): string {
  const where = forge.kind === 'github' ? 'GitHub' : 'Forgejo'
  const repo = safeLine(originName(origin))
  const login = forge.kind === 'forgejo' ? `, tea login ${safeLine(forge.login.name)}` : ''
  const kind = pr.isDraft ? 'draft ' : ''
  const title = pr.isDraft && forge.kind === 'forgejo' ? `WIP: ${pr.title}` : pr.title

  return `Open a ${kind}pull request on ${where} (${repo}${login}): ${pr.base} ← ${pr.branch}. Pushes ${pr.branch} to origin first.\n\nTitle: ${title}\n\n${pr.body}`
}

function withHeading(heading: string, lines: string[]): string | null {
  if (lines.length === 0) {
    return null
  }

  return [heading, ...lines].join('\n')
}

function sizeLine(lines: CodeLines): string {
  const noun = lines.files === 1 ? 'file' : 'files'

  return `- Size: +${lines.added} -${lines.deleted} code lines in ${lines.files} ${noun} (not counting Markdown, docs, tests, snapshots and lockfiles)`
}

function criterionLine(criterion: Criterion): string {
  const box = criterion.isMet ? 'x' : ' '
  const how = criterion.how === '' ? '' : ` — ${bodyText(criterion.how)}`

  return `- [${box}] ${blockText(criterion.text)}${how}`
}

function evidenceLines(tools: ToolRun[], results: ReviewResult[], isReviewCurrent: boolean): string[] {
  const hasEvidence = tools.length > 0 || results.length > 0

  if (hasEvidence && !isReviewCurrent) {
    return ['- Review: stale (the last review is of an earlier state)']
  }

  return [...tools.filter(tool => tool.status !== 'absent').map(toolLine), ...reviewLines(results)]
}

function toolLine(tool: ToolRun): string {
  const command = safeLine(tool.command ?? tool.name)

  if (tool.status === 'ran') {
    return `- ${codeSpan(command)} — ran`
  }

  return `- ${codeSpan(command)} — failed to run: ${bodyText(tool.text ?? 'no reason given')}`
}

/** `text` as a CommonMark code span: fenced by one backtick more than its longest run, and padded with a space when it starts or ends with a backtick. */
function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length))
  const fence = '`'.repeat(longest + 1)
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''

  return `${fence}${pad}${text}${pad}${fence}`
}

function reviewLines(results: ReviewResult[]): string[] {
  if (results.length === 0) {
    return []
  }

  const counts = countsText(
    Object.entries(RESULT_LABELS).map(([status, label]): [string, number] => [
      label,
      results.filter(result => result.status === status).length,
    ]),
  )
  const families = reviewFamilies(results)
  const suffix = families.length > 0 ? ` (rules reviewed: ${families.join(', ')})` : ''

  return [`- Review: ${counts}${suffix}`]
}

function reviewFamilies(results: ReviewResult[]): string[] {
  const found = results.map(result => familyOf(result.id))

  return [...new Set(found.filter((family): family is string => family !== null))]
}

function familyOf(id: string): string | null {
  const rule = RULE_ID.exec(id)?.[1]

  if (rule !== undefined) {
    return rule
  }

  return PROJECT_ID.test(id) ? 'P' : null
}

function gateLine(rows: GateRow[]): string {
  if (rows.length === 0) {
    return '- Gate: pass, no findings'
  }

  const noun = rows.length === 1 ? 'finding' : 'findings'

  return `- Gate: pass — ${rows.length} ${noun}: ${countsText(gateCounts(rows))}`
}

function gateCounts(rows: GateRow[]): [string, number][] {
  const dispositions = new Set<string>(['fixed', 'deferred', 'rejected', ...rows.map(row => row.disposition)])

  return [...dispositions].map(disposition => [
    disposition,
    rows.filter(row => row.disposition === disposition).length,
  ])
}

function countsText(counts: [string, number][]): string {
  return counts
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${n} ${label}`)
    .join(', ')
}

function notesLines(input: ShipInput, rows: GateRow[], isIntoDefault: boolean): string[] {
  const notes = input.notes.map(note => `- ${blockText(note)}`)
  const deferred = rows
    .filter(row => row.disposition === 'deferred')
    .map(row => `- Deferred ${bodyText(row.id)}: ${bodyText(row.finding)} — ${bodyText(row.reason)}`)
  const merges = !isIntoDefault && input.issues.closes.length > 0
    ? [
        `- Merges into \`${input.base}\`, not the default branch: close ${input.issues.closes.join(', ')} by hand after it merges.`,
      ]
    : []

  return [...notes, ...deferred, ...merges]
}

function issueLines(input: ShipInput): string | null {
  const lines = [
    ...input.issues.closes.map(ref => `Closes ${ref}`),
    ...input.issues.refs.map(ref => `Refs ${ref}`),
  ]

  if (lines.length === 0) {
    return null
  }

  return lines.join('\n')
}
