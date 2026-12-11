import { read } from 'claude-code'
import type { CommandRunInput, EngineInterface, Register } from 'claude-code'

import type { Grant, GrantAction } from '../../types'
import { addGrant, EMPTY_BOOK, readBook, revokeGrants, useGrant, watchedPulls } from './book'
import { readIntent } from './intent'
import { describeGrant, findGrant, isProtectedBranch } from './model'
import { checkoutAt, defaultBranch, isRepoGrantable, isSameRepository, joinDir, resolveIntent } from './resolve'
import { readCommand, words } from './shell'
import { type GrantInput, INPUT_SCHEMA, readSpec, type SpecResult, wordsToInput } from './spec'
import { drawPane, listText, statusText } from './view'

const PANE_ID = 'forge-grants'
const COMMAND = 'grants'
const GRANT_TOOL = 'grant'
const LIST_TOOL = 'grants'
const GRANT_NAME = 'mcp__forge__grant'
const LIST_NAME = 'mcp__forge__grants'
const BRANCH_ACTIONS: ReadonlySet<GrantAction> = new Set(['push', 'commit', 'open-pr'])
const PERSON = new Set(['composer', 'bridge'])
const USAGE = [
  'Usage:',
  '  /grants                                  open the grants pane',
  '  /grants add <action> <target> [number|branch] [in host/owner/repo] [once]',
  '  /grants revoke <id>... | all',
  'Actions: comment, push, commit, open-pr, create-issue. Targets: watched, pr, issue, branch, repo.',
].join('\n')

async function refreshStatus($: EngineInterface) {
  $.ui.status(statusText(await readBook($)))
}

async function checkSpec($: EngineInterface, input: GrantInput): Promise<SpecResult> {
  const dir = await $.session.cwd()

  return readSpec(input, await checkoutAt($, dir), await defaultBranch($, dir))
}

async function revoke($: EngineInterface, ids: string[] | null): Promise<string> {
  const removed = await revokeGrants($, ids)

  await refreshStatus($)

  return removed === 0 ? 'No grant revoked.' : `Revoked ${removed} grant${removed === 1 ? '' : 's'}.`
}

async function addFromCommand($: EngineInterface, e: CommandRunInput, rest: string[]): Promise<string> {
  const checked = await checkSpec($, wordsToInput(rest, `/grants add ${rest.join(' ')}`))

  if (!PERSON.has(e.origin.kind)) return 'Only a person typing /grants add can record a grant.'

  if ('error' in checked) return `Not granted: ${checked.error}.`

  const grant = await addGrant($, checked.grant)

  await refreshStatus($)

  return `Granted ${grant.id}: ${describeGrant(grant)}.`
}

async function runCommand($: EngineInterface, e: CommandRunInput): Promise<string> {
  const [verb, ...rest] = words(e.args) ?? ['help']

  switch (verb) {
    case undefined:
    case 'show': {
      const opened = await $.ui.open({ id: PANE_ID, title: 'Grants' })

      return opened.isPlaced ? listText(await readBook($)) : `Grants pane not shown: ${opened.reason}`
    }
    case 'add':
      return addFromCommand($, e, rest)
    case 'revoke':
      return revoke($, rest.includes('all') ? null : rest)
    default:
      return USAGE
  }
}

function commandOf(input: unknown): string | null {
  const command = typeof input === 'object' && input !== null ? (input as { command?: unknown }).command : null

  return typeof command === 'string' ? command : null
}

async function directoryOf($: EngineInterface, sessionDir: string, agentId: string | undefined): Promise<string | null> {
  if (agentId === undefined) return sessionDir

  return (await $.agent.list()).find(agent => agent.id === agentId)?.cwd ?? null
}

function isRepoWideBranchGrant(grant: Grant): boolean {
  return grant.target.kind === 'repo' && BRANCH_ACTIONS.has(grant.action)
}

function isUsable(grant: Grant, isAllowed: boolean, agentId: string | undefined, isRepoGrantable: boolean): boolean {
  if (isAllowed && grant.span !== 'session') return false

  return !isRepoWideBranchGrant(grant) || (agentId === undefined && isRepoGrantable)
}

/** The grant that lets a Bash command through without asking, if any; `isAllowed` leaves single-use grants for a command that asks. */
async function grantFor($: EngineInterface, command: string, agentId: string | undefined, isAllowed: boolean) {
  const plain = readCommand(command)
  const raw = plain === null ? null : readIntent(plain.argv)
  const sessionDir = await $.session.cwd()
  const baseDir = await directoryOf($, sessionDir, agentId)

  if (plain === null || raw === null || baseDir === null) return null

  const dir = plain.cwd === null ? baseDir : joinDir(baseDir, plain.cwd)
  const target = raw.cwd === null ? dir : joinDir(dir, raw.cwd)
  const intent = await resolveIntent($, raw, dir)

  if (intent === null) return null

  if (BRANCH_ACTIONS.has(intent.action)) {
    if (intent.branch === null || isProtectedBranch(intent.branch, await defaultBranch($, target))) return null
  }

  if ((intent.action === 'push' || intent.action === 'commit') && !(await isSameRepository($, target, sessionDir))) return null

  const isGrantable = BRANCH_ACTIONS.has(intent.action) && (await isRepoGrantable($, raw, intent, target))
  const grants = (await readBook($)).grants.filter(one => isUsable(one, isAllowed, agentId, isGrantable))
  const grant = findGrant(grants, intent, await watchedPulls($))

  return grant === null ? null : { grant, intent }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await $.command.register({
      name: COMMAND,
      description: 'Show, add or revoke the approvals this session runs forge commands under',
      argumentHint: '[add <action> <target> … | revoke <id>…]',
    })
    await $.tool.register({
      name: GRANT_TOOL,
      description:
        'Record a scoped approval the person just gave, so matching forge commands (comment, push, commit, open-pr, create-issue) run without asking again this session. The person confirms every grant.',
      inputSchema: INPUT_SCHEMA,
    })
    await $.tool.register({
      name: LIST_TOOL,
      description: 'List the approvals granted this session, to check before asking the person again.',
      isReadOnly: true,
    })
    await refreshStatus($)

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => ({ text: await runCommand($, e) }))

  on('tool.check', { tool: GRANT_NAME }, async ($, e, next) => {
    const verdict = await next(e)
    const checked = await checkSpec($, (e.input ?? {}) as GrantInput)

    if (verdict.decision === 'deny') return verdict

    if ('error' in checked) return { decision: 'deny', reason: `Not granted: ${checked.error}` }

    return { decision: 'ask', reason: `Grant ${describeGrant(checked.grant)}? "${checked.grant.note}"` }
  }).catch(() => ({ decision: 'deny', reason: 'The grant could not be checked.' }))

  on('tool.run', { tool: GRANT_NAME }, async ($, e) => {
    const checked = await checkSpec($, e as GrantInput)

    if ('error' in checked) return { deny: `Not granted: ${checked.error}` }

    const grant = await addGrant($, checked.grant)

    await refreshStatus($)

    return { result: `Granted ${grant.id}: ${describeGrant(grant)}.` }
  })

  on('tool.run', { tool: LIST_NAME }, async $ => {
    return { result: listText(await readBook($)) }
  })

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const verdict = await next(e)
    const command = commandOf(e.input)
    const found = verdict.decision === 'deny' || command === null ? null : await grantFor($, command, e.agentId, verdict.decision === 'allow')

    if (found === null) return verdict

    if (e.tool_use_id !== undefined) {
      await useGrant($, found.grant, found.intent.summary)
      await refreshStatus($)
    }

    return { decision: 'allow', reason: `forge grant ${found.grant.id}: ${describeGrant(found.grant)}` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) =>
    drawPane($.ui.resolve(e), (await read($, { plugin: 'forge', key: 'book' })) ?? EMPTY_BOOK, {
      revoke: ids => void revoke($, ids),
    }),
  )
}
