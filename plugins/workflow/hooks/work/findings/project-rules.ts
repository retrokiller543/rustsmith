import type { EngineInterface } from 'claude-code'

import { bullets, prose } from '../plan'
import { capture } from '../record-files'

/** The tag of a project rule: the reviewer that checks it. */
export type ProjectTag = 'review' | 'manual' | `review: ${string}`

/** A numbered project rule (`**P<n>**`) from an instruction file, with the tag that names the reviewer checking it. */
export type ProjectRule = { id: string; text: string; tag: ProjectTag; file: string }

const RULE = /^\*\*(P\d+)\*\*\s+(.*)$/
const TAG = /`\[(review|manual|review:\s*([\w-]+:[\w-]+))\]`\s*$/
const DEFAULT_TAG: ProjectTag = 'review'
const RULES_REVIEWER = 'rules:reviewer'
const HEADER = 'Project rules, appended by the /work mod:'
const INSTRUCTION_GLOBS = ['*AGENTS.md', '*CLAUDE.md']
const INSTRUCTION_NAMES = ['AGENTS.md', 'CLAUDE.md']

/** The tag a rule's text ends with, a reviewer's tag normalized to `review: <name>`; `review` when there is none. */
function tagOf(body: string): ProjectTag {
  const [, tag = DEFAULT_TAG, reviewer] = TAG.exec(body) ?? []

  return reviewer === undefined ? (tag as 'review' | 'manual') : `review: ${reviewer}`
}

/** The numbered rules of one instruction file: each `**P<n>**` bullet outside fenced code, tagged `review` when it has no tag. */
export function readProjectRules(file: string, text: string): ProjectRule[] {
  const rules: ProjectRule[] = []

  for (const bullet of bullets(prose(text))) {
    const [, id = '', body = ''] = RULE.exec(bullet) ?? []

    if (id !== '') rules.push({ id, text: body, tag: tagOf(body), file })
  }

  return rules
}

/** Whether an instruction file applies to a change: a root file always does, a nested one when its directory is touched or named by the prompt. */
export function isCovering(file: string, touched: readonly string[], prompt: string): boolean {
  const directory = file.slice(0, file.lastIndexOf('/') + 1)

  if (directory === '') return true

  return touched.some(path => path.startsWith(directory)) || prompt.includes(directory)
}

/** The rules a reviewer checks: `rules:reviewer` owns the `review` and `manual` rules and its own tag, any other reviewer only its own tag. */
export function ownedBy(subagentType: string, rules: readonly ProjectRule[]): ProjectRule[] {
  const tags = subagentType === RULES_REVIEWER ? ['review', 'manual', `review: ${RULES_REVIEWER}`] : [`review: ${subagentType}`]

  return rules.filter(rule => tags.includes(rule.tag))
}

/** The note added to a reviewer's prompt with its project rules, the instruction files `rules:reviewer` reads for the rest, and what could not be read for any reviewer; null when there is none of them. */
export function projectRulesNote(subagentType: string, rules: readonly ProjectRule[], files: readonly string[], unread: readonly string[] = []): string | null {
  const lines = ownedBy(subagentType, rules).map(rule => `- **${rule.id}** ${rule.text} (${rule.file})`)
  const readsConventions = subagentType === RULES_REVIEWER && files.length > 0

  if (readsConventions) {
    lines.push(`Un-numbered conventions: read ${files.join(', ')} in the worktree and treat each rule in their prose as \`[review]\`, labelled by file and topic (\`AGENTS.md: typed errors\`).`)
  }

  if (unread.length > 0) {
    lines.push(`Could not read the project rules: ${unread.join('; ')}. Read the worktree's \`AGENTS.md\` and \`CLAUDE.md\` files yourself for your \`P#\` rules; do not conclude the project has none.`)
  }

  if (lines.length === 0) return null

  return [HEADER, ...lines].join('\n')
}

/** The lines of a command's output; none when it failed. */
function linesOf(output: string | null): string[] {
  return (output ?? '').split('\n').filter(line => line !== '')
}

/** The instruction files of a worktree, tracked or not, named exactly `AGENTS.md` or `CLAUDE.md` at any depth, sorted; null when git cannot list them. */
async function instructionFiles($: EngineInterface, worktree: string): Promise<string[] | null> {
  const listed = await capture($, ['git', 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...INSTRUCTION_GLOBS], worktree)
  const names = linesOf(listed).filter(file => INSTRUCTION_NAMES.includes(file.slice(file.lastIndexOf('/') + 1)))

  return listed === null ? null : [...new Set(names)].sort()
}

/** The paths a change touches: those changed against HEAD and those untracked; null when either listing failed. */
async function touchedPaths($: EngineInterface, worktree: string): Promise<string[] | null> {
  const changed = await capture($, ['git', 'diff', '--name-only', 'HEAD'], worktree)
  const untracked = await capture($, ['git', 'ls-files', '--others', '--exclude-standard'], worktree)

  return changed === null || untracked === null ? null : [...linesOf(changed), ...linesOf(untracked)]
}

/** The `P#` rules of the given instruction files, read in order, and the files that could not be read. */
async function readRules($: EngineInterface, worktree: string, files: readonly string[]): Promise<{ rules: ProjectRule[]; unread: string[] }> {
  const rules: ProjectRule[] = []
  const unread: string[] = []

  for (const file of files) {
    const text = await $.fs.read(`${worktree}/${file}`).catch(() => null)

    if (text === null) unread.push(file)
    else rules.push(...readProjectRules(file, text))
  }

  return { rules, unread }
}

/** The project rules note for a reviewer spawned in a worktree, from the instruction files that cover the change; null when there is none and nothing failed. A failed listing or read adds a line telling the reviewer to read the instruction files itself. */
export async function projectRulesFor($: EngineInterface, worktree: string, subagentType: string, prompt: string): Promise<string | null> {
  const files = await instructionFiles($, worktree)
  const touched = await touchedPaths($, worktree)
  const covering = (files ?? []).filter(file => isCovering(file, touched ?? [], prompt))
  const { rules, unread: unreadFiles } = await readRules($, worktree, covering)
  const unread = [
    ...(files === null ? ['git could not list the instruction files'] : []),
    ...(touched === null ? ['git could not list the touched paths, so nested instruction files may be missing'] : []),
    ...(unreadFiles.length > 0 ? [`${unreadFiles.join(', ')} could not be read`] : []),
  ]

  return projectRulesNote(subagentType, rules, covering, unread)
}
