import type { EngineInterface, Register, Timer } from 'claude-code'

import { registerConfigHooks, registerConfigTool, startSetup, wakeSetup } from './config/register'
import { messageOf, orTell, TOO_LONG } from './errors'
import { projectRulesFor } from './findings/project-rules'
import { decidedNote, isReviewer, reviewerStarted, takeOrder } from './findings/report'
import { refreshForge } from './forge'
import { registerGateHooks } from './gate/register'
import { registerGateTool } from './gate/tool'
import { noticeInbox, registerInboxHooks, registerInboxTools } from './inbox/register'
import { registerFreezeHooks, registerWorkHooks, registerWorkTool } from './items/register'
import { commandOf, limitVerdict } from './limits'
import { refreshLocal, rememberStart } from './local'
import { registerPane } from './pane'
import { syncCounts } from './pane-titles'
import { takeOverOldPlace, TABS } from './panes'
import { ATTACH, ATTACH_USAGE, attachCommand, DETACH } from './scope/command'
import { closeOldPanes, COMMAND, registerSeatHooks, SEAT_ARGUMENTS, showSeat, wanted } from './seats'
import { safeLine } from './ship/model'
import { registerShipHooks, registerShipTool } from './ship/register'
import { checkoutAt } from './state'
import { checkoutIn, forgetFinishedRuns, isImplementer, namesUnknown, runEnded, runStarted, runUsedTool, tierOf } from './runs'
import { commitVerdict, leftTo, registerCommitHooks } from './tasks/commit-check'
import { deliverReport, forgetHandBack, trackHandBack } from './tasks/report'
import { forgetAgent } from './tasks/started'
import { checkWrittenPlan, registerTaskHooks, registerTaskTools } from './tasks/tool'
import { drawBand, isBandWanted } from './view/band'
import { forceWatchPoll, syncWatch } from './watch/watcher'

const SETUP_ARG = 'setup'
const ARGUMENTS = `[${[...TABS, ...SEAT_ARGUMENTS, ATTACH_USAGE, SETUP_ARG].join(' | ')}]`
const LOCAL_EVERY_MS = 15_000
const FORGE_EVERY_MS = 120_000
const PUSH = /\bgit\b[^|;&]*\bpush\b/
const FORGE_CHANGING = /\bgit\b[^|;&]*\bpush\b|\bgh\s+pr\b|\btea\s+(pulls?|pr)\b|\bfj\s+pr\b/

let localTimer: Timer | undefined
let forgeTimer: Timer | undefined
let isForgeStale = false

function ignore() {
  return undefined
}

/** What a failed registration of a group of the mod's tools does: tell the person in a toast, since the agent then works without them. */
function registrationFailed($: EngineInterface, what: string): (error: unknown) => void {
  return error => $.ui.toast(`The workflow ${what} tools could not be registered: ${messageOf(error)}`)
}

async function refreshLocalState($: EngineInterface) {
  await refreshLocal($)
  await syncWatch($)
  await noticeInbox($)
}

async function refreshEverything($: EngineInterface) {
  await refreshLocalState($)
  await refreshForge($)
}

/** What `/work attach <name>` answers: it reads the board anew, attaches the work the name picks and opens the Work tab on it; any other name, and `none`, says what happened and opens nothing. */
async function attachNamed($: EngineInterface, name: string) {
  const failure = await refreshEverything($).then(() => null, (error: unknown) => messageOf(error))

  await syncCounts($)

  const { scope, text } = await attachCommand($, name, failure !== null)

  return { text: `${scope === null || name === DETACH ? text : `${text} ${await showSeat($, { seat: 'dock', tab: 'work' })}`}${failure === null ? '' : ` The board could not be read anew: ${failure}.`}` }
}

function startTimers($: EngineInterface) {
  localTimer ??= $.clock.every(LOCAL_EVERY_MS, () => {
    forgetFinishedRuns()
    void refreshLocalState($).catch(ignore)
  })
  forgeTimer ??= $.clock.every(FORGE_EVERY_MS, () => void refreshForge($).catch(ignore))
}

export const register: Register = on => {
  registerFreezeHooks(on)

  on('session.start', async ($, e, next) => {
    const result = await next(e)

    rememberStart(e.cwd)
    await orTell($, 'The place of an earlier version could not be taken over', takeOverOldPlace($))
    await closeOldPanes($)
    await $.command.register({
      name: COMMAND,
      description: 'Open the work sidebar: what needs you, worktrees and pull requests, reviews and gates, and plan tasks',
      argumentHint: ARGUMENTS,
    })
    void refreshEverything($).catch(ignore)
    startTimers($)
    await registerInboxTools($).catch(registrationFailed($, 'Needs you'))
    await registerWorkTool($).catch(registrationFailed($, 'work'))
    await registerTaskTools($).catch(registrationFailed($, 'task'))
    await registerGateTool($).catch(registrationFailed($, 'gate'))
    await registerShipTool($).catch(registrationFailed($, 'pull request'))
    await registerConfigTool($).catch(registrationFailed($, 'setup'))

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    if (e.args.trim() === SETUP_ARG) return startSetup($)

    const [word, ...named] = e.args.trim().split(/\s+/)

    if (word === ATTACH) return attachNamed($, named.join(' '))

    const asked = await wanted($, e.args)

    if (asked === null) return { text: `Usage: /work ${ARGUMENTS}` }

    await refreshEverything($).catch(ignore)

    await syncCounts($)
    await closeOldPanes($)

    return { text: await showSeat($, asked) }
  }).catch(($, e, next) => ({ text: `/${COMMAND} failed: ${next.error.message ?? TOO_LONG}` }))

  on('agent.spawn', async ($, e, next) => {
    const tier = tierOf(e.subagentType)
    const reviewed = isReviewer(e.subagentType) ? checkoutIn(e.prompt) : null
    const rules = reviewed === null ? null : await projectRulesFor($, reviewed, e.subagentType, e.prompt)
    const decided = reviewed === null ? null : decidedNote(checkoutAt(reviewed)?.records.decisions ?? [])

    if (e.resume !== undefined) forgetHandBack(e.resume.agentId)

    if (tier !== null && namesUnknown(e.prompt)) await refreshLocal($).catch(ignore)

    const result = await next(rules === null && decided === null ? e : { ...e, prompt: [e.prompt, rules, decided].filter(note => note !== null).join('\n\n') })

    if (tier !== null && result.agentId !== undefined) {
      runStarted($, result.agentId, tier, e, result.model ?? e.model ?? e.parentModel)
    }

    if (isReviewer(e.subagentType) && result.agentId !== undefined) reviewerStarted(result.agentId, e.subagentType, reviewed)

    return result
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const order = takeOrder(e.agentId)

    runEnded($, e.agentId, e.status)
    forgetAgent(e.agentId)

    return deliverReport($, e, await next(order === null ? e : { ...e, text: order }))
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const isPush = e.tool === 'Bash' && PUSH.test(e.command)

    if (e.agentId !== undefined) runUsedTool($, e.agentId, e.tool, e)

    if (e.tool === 'Bash' && FORGE_CHANGING.test(e.command)) isForgeStale = true

    const result = await trackHandBack(e, () => next(e))

    if (isPush) forceWatchPoll()

    return checkWrittenPlan($, e, result)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const wasStale = isForgeStale

    isForgeStale = false
    await wakeSetup($, e)
    void (wasStale ? refreshEverything($) : refreshLocalState($)).catch(ignore)

    return result
  })

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const verdict = await next(e)
    const command = commandOf(e.input)

    if (e.agentId === undefined || command === null) return verdict

    const call = { agentId: e.agentId, id: e.tool_use_id, command }

    if (verdict.decision !== 'allow') return leftTo(call, verdict)

    try {
      const limited = (await isImplementer($, call.agentId)) ? limitVerdict(verdict, command) : verdict

      return limited === verdict ? leftTo(call, verdict) : await commitVerdict($, call, verdict, limited)
    } catch (error) {
      return leftTo(call, { decision: 'ask', reason: safeLine(`The implementer limits could not be checked: ${messageOf(error)}`) })
    }
  })

  registerInboxHooks(on)
  registerWorkHooks(on)
  registerTaskHooks(on)
  registerCommitHooks(on)
  registerGateHooks(on)
  registerShipHooks(on)
  registerConfigHooks(on)
  registerSeatHooks(on)
  registerPane(on)

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey || !isBandWanted()) return next(e)

    return drawBand($.ui.resolve(e), e.props.bodyColumns)
  })
}
