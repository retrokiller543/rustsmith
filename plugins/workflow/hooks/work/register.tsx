import type { EngineInterface, Register, Timer } from 'claude-code'

import { refreshForge } from './forge'
import { refreshLocal, rememberStart } from './local'
import { forgetFinishedRuns, runEnded, runStarted, runUsedTool, tierOf } from './runs'
import { drawBand, drawPane, isBandWanted } from './view'
import { forceWatchPoll, syncWatch } from './watch/watcher'

const PANE_ID = 'workflow-work'
const COMMAND = 'work'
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

async function refreshEverything($: EngineInterface) {
  await refreshLocal($)
  await refreshForge($)
}

function startTimers($: EngineInterface) {
  localTimer ??= $.clock.every(LOCAL_EVERY_MS, () => {
    forgetFinishedRuns()
    void refreshLocal($).catch(ignore)
    void syncWatch($).catch(ignore)
  })
  forgeTimer ??= $.clock.every(FORGE_EVERY_MS, () => void refreshForge($).catch(ignore))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    rememberStart(e.cwd)
    await $.command.register({
      name: COMMAND,
      description: 'Open a sidebar of worktrees, their pull requests and CI, plans and running implementers',
    })
    void refreshEverything($).catch(ignore)
    void syncWatch($).catch(ignore)
    startTimers($)

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async $ => {
    const opened = await $.ui.open({ id: PANE_ID, title: 'Work' })

    await refreshEverything($).catch(ignore)
    await syncWatch($).catch(ignore)

    return { text: opened.isPlaced ? 'Work sidebar opened.' : `Work sidebar not shown: ${opened.reason}` }
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const tier = tierOf(e.subagentType)
    const result = await next(e)

    if (tier !== null && result.agentId !== undefined) {
      runStarted($, result.agentId, tier, e, result.model ?? e.model ?? e.parentModel)
    }

    return result
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    runEnded($, e.agentId, e.status)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const isPush = e.tool === 'Bash' && PUSH.test(e.command)

    if (e.agentId !== undefined) runUsedTool($, e.agentId, e.tool, e)

    if (e.tool === 'Bash' && FORGE_CHANGING.test(e.command)) isForgeStale = true

    const result = await next(e)

    if (isPush) forceWatchPoll()

    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const wasStale = isForgeStale

    isForgeStale = false
    void (wasStale ? refreshEverything($) : refreshLocal($)).catch(ignore)
    void syncWatch($).catch(ignore)

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE_ID }, ($, e) => drawPane($.ui.resolve(e)))

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey || !isBandWanted()) return next(e)

    return drawBand($.ui.resolve(e))
  })
}
