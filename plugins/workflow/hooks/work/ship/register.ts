import type { EngineInterface, On } from 'claude-code'

import { messageOf } from '../errors'
import { refreshForge, type Reachable } from '../forge'
import type { Origin } from '../origin'
import { askText, buildBody } from './body'
import { cliName, createCommand, grantQuery, prUrl, pushArgv, sessionGrant, upstreamArgv } from './command'
import { bodyFactsOf, readShipFacts } from './facts'
import { OPEN_PR_SCHEMA, readShipInput } from './input'
import { safeLine, type PrCommand, type PullRequestDraft, type ShipFacts } from './model'
import { openPullFor, refusals, refusalText } from './refusals'

export const OPEN_PR_TOOL = 'open_pr'
export const OPEN_PR_NAME = 'mcp__workflow__open_pr'

const REMEMBERED = 20
const PROCESS_TIMEOUT_MS = 120_000
const ARROW = '\u2190'
const CHANGED =
  'open_pr refused: the branch, the gate or the body changed after the check, or the check was not seen; nothing was pushed or opened. Call open_pr again.'

/** A pull request ready to open: what the person sees, how it is opened and what they approve. */
type Ready = {
  facts: ShipFacts
  forge: Reachable
  origin: Origin
  draft: PullRequestDraft
  command: PrCommand
  query: string | null
  snapshot: string
}

/** What a call to `open_pr` comes to: the reason it is refused, or the pull request to open. */
type Prepared = { refused: string } | { refused?: undefined; ready: Ready }

/** The snapshot of each call the person was shown, by `tool_use_id`; the oldest of more than `REMEMBERED` is dropped. */
const approved = new Map<string, string>()

function remember(id: string, snapshot: string) {
  approved.set(id, snapshot)

  for (const oldest of approved.keys()) {
    if (approved.size <= REMEMBERED) break

    approved.delete(oldest)
  }
}

function takeApproved(id: string | undefined): string | null {
  const snapshot = id === undefined ? null : (approved.get(id) ?? null)

  if (id !== undefined) approved.delete(id)

  return snapshot
}

function refused(text: string): { refused: string } {
  return { refused: `open_pr refused: ${text}` }
}

async function prepare($: EngineInterface, raw: unknown, agentId: string | undefined): Promise<Prepared> {
  const input = readShipInput(raw)

  if (typeof input === 'string') return refused(input)

  const facts = await readShipFacts($, input, agentId)

  if ('kind' in facts) return refused(refusalText(facts))

  const found = refusals(facts)

  if (found.length > 0) return refused(found.map(refusalText).join(' '))

  const { forge, origin } = facts

  if (forge === null || origin === null) return refused(refusalText({ kind: 'no-forge', host: origin?.host ?? null }))

  const draft: PullRequestDraft = {
    base: input.base,
    branch: facts.branch,
    title: input.title,
    body: buildBody(bodyFactsOf(facts)),
    isDraft: input.isDraft,
  }

  const command = createCommand(forge, origin, draft)

  return {
    ready: {
      facts,
      forge,
      origin,
      draft,
      command,
      query: grantQuery(forge.kind, facts.worktree, draft.base, draft.branch, origin),
      snapshot: JSON.stringify({ worktree: facts.worktree, head: facts.head, origin, argv: command.argv, stdin: command.stdin }),
    },
  }
}

/** Whether the engine holds a session grant to open pull requests from this branch, asked through the shortened command a forge grant reads. */
async function isGranted($: EngineInterface, ready: Ready, agentId: string | undefined): Promise<string | null> {
  if (ready.query === null) return null

  const verdict = await $.tool.check({ tool: 'Bash', input: { command: ready.query } })

  return verdict.decision === 'allow' && sessionGrant(verdict.reason, ready.draft.branch, ready.origin, agentId) !== null ? (verdict.reason ?? null) : null
}

function firstLine(stderr: string, exitCode: number): string {
  return safeLine(stderr.trim().split('\n')[0] || `exit ${exitCode}`)
}

function resultText(ready: Ready, stdout: string): string {
  const { facts, draft, forge } = ready
  const { base, branch, isDraft } = draft
  const url = prUrl(stdout)
  const stacked = forge.kind === 'github' && Array.isArray(facts.pulls) ? openPullFor(facts.pulls, base) : null
  const closes = facts.input.issues.closes
  const isIntoDefault = bodyFactsOf(facts).isIntoDefault
  const notes = [
    stacked === null ? '' : ` Its base ${base} is the branch of #${stacked.number} (${safeLine(stacked.url)}): register the stack with the using-github-stacks skill.`,
    !isIntoDefault && closes.length > 0 ? ` It merges into ${base}, not the default branch: close ${closes.join(', ')} by hand after it merges.` : '',
    ' Offer workflow:watch-pr to follow it.',
  ]

  return `Opened ${url === null ? 'the pull request' : safeLine(url)} (${base} ${ARROW} ${branch}${isDraft ? ', draft' : ''}).${notes.join('')}`
}

/** Pushes the branch, then opens the pull request; the reply to the agent, or a deny that says what happened. */
async function open($: EngineInterface, ready: Ready): Promise<{ result: string } | { deny: string }> {
  const { facts, draft, command } = ready
  const cwd = facts.worktree
  const pushed = await $.process.run(pushArgv(draft.branch, facts.head), { cwd, timeoutMs: PROCESS_TIMEOUT_MS })

  if (pushed.exitCode !== 0) return { deny: `git push failed: ${firstLine(pushed.stderr, pushed.exitCode)}. Nothing was opened.` }

  const created = await $.process.run(command.argv, {
    cwd,
    timeoutMs: PROCESS_TIMEOUT_MS,
    ...(command.stdin === null ? {} : { stdin: command.stdin }),
  })

  if (created.exitCode !== 0) {
    return {
      deny: `${cliName(ready.forge.kind)} failed after the push: ${firstLine(created.stderr, created.exitCode)}. ${draft.branch} is pushed; no pull request was opened.`,
    }
  }

  // The 2-minute poll reads the forge again if this refresh fails, so its failure costs only a late sidebar.
  void refreshForge($).catch(() => undefined)

  const tracked = await $.process.run(upstreamArgv(draft.branch), { cwd, timeoutMs: PROCESS_TIMEOUT_MS })
  const untracked = tracked.exitCode === 0 ? '' : ` Setting the upstream of ${draft.branch} failed: ${firstLine(tracked.stderr, tracked.exitCode)}.`

  return { result: `${resultText(ready, created.stdout)}${untracked}` }
}

export async function registerShipTool($: EngineInterface) {
  await $.tool.register({
    name: OPEN_PR_TOOL,
    description:
      'Open the pull request of a worktree whose review gate passed on its current files. Give the title, what and why, the changes, acceptance criteria, notes, issues and base; the mod adds Verification, the deferred gate rows, the code-line count and the closing lines, shows the person the exact title and body (a session open-pr grant skips that), pushes the branch and opens the pull request on GitHub or Forgejo. It never commits.',
    inputSchema: OPEN_PR_SCHEMA,
  })
}

export function registerShipHooks(on: On) {
  on('tool.check', { tool: OPEN_PR_NAME }, async ($, e, next) => {
    const verdict = await next(e)

    if (verdict.decision === 'deny') return verdict

    const prepared = await prepare($, e.input, e.agentId)

    if (prepared.refused !== undefined) return { decision: 'deny' as const, reason: prepared.refused }

    const { ready } = prepared
    const reason = await isGranted($, ready, e.agentId)

    if (e.tool_use_id !== undefined) remember(e.tool_use_id, ready.snapshot)

    if (reason !== null) return { decision: 'allow' as const, reason }

    return { decision: 'ask' as const, reason: askText(ready.forge, ready.origin, ready.draft) }
  }).catch(($, e, next) => ({
    decision: 'deny' as const,
    reason: `open_pr could not be checked: ${safeLine(messageOf(next.error))}; nothing was pushed or opened.`,
  }))

  on('tool.run', { tool: OPEN_PR_NAME }, async ($, e) => {
    const shown = takeApproved(e.tool_use_id)
    const prepared = await prepare($, e, e.agentId)

    if (prepared.refused !== undefined) return { deny: prepared.refused }

    if (shown === null || shown !== prepared.ready.snapshot) return { deny: CHANGED }

    return open($, prepared.ready)
  }).catch(($, e, next) => ({
    deny: `open_pr failed: ${safeLine(messageOf(next.error))}. Check whether the branch was pushed before calling it again.`,
  }))
}
