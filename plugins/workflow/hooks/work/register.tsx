import type { EngineInterface, Register, Timer } from 'claude-code'

import { refreshForge } from './forge'
import { refreshLocal, rememberStart } from './local'
import { forgetFinishedRuns, runEnded, runStarted, runUsedTool, tierOf } from './runs'
import { drawBand, isBandWanted } from './view/band'
import { drawReview } from './view/review'
import { drawTasks } from './view/tasks'
import { drawPane } from './view/work'
import { forceWatchPoll, syncWatch } from './watch/watcher'

const COMMAND = 'work'

const WORK_PANE = 'workflow-work'
const REVIEW_PANE = 'workflow-review'
const TASKS_PANE = 'workflow-tasks'

/** One tab of the sidebar: the pane it is and its title. */
type Tab = { id: string; title: string }

const TABS: Record<string, Tab> = {
  work: { id: WORK_PANE, title: 'Work' },
  review: { id: REVIEW_PANE, title: 'Review' },
  tasks: { id: TASKS_PANE, title: 'Tasks' },
}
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
      description: 'Open the work sidebar: worktrees and pull requests, each worktree\'s review and gate, and plan tasks',
      argumentHint: '[work | review | tasks | all]',
    })
    void refreshEverything($).catch(ignore)
    void syncWatch($).catch(ignore)
    startTimers($)

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    const asked = e.args.trim() || 'work'
    const tabs = asked === 'all' ? Object.values(TABS) : [TABS[asked]].filter(tab => tab !== undefined)

    if (tabs.length === 0) return { text: `Usage: /work [${[...Object.keys(TABS), 'all'].join(' | ')}]` }

    await refreshEverything($).catch(ignore)
    await syncWatch($).catch(ignore)

    const opened = await Promise.all(tabs.map(tab => $.ui.open({ id: tab.id, title: tab.title })))
    const refused = opened.find(result => !result.isPlaced)

    return { text: refused === undefined ? `Opened ${tabs.map(tab => tab.title).join(', ')}.` : `Not shown: ${refused.reason}` }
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

  on('ui.render', { component: 'Pane', requestId: WORK_PANE }, ($, e) => drawPane($.ui.resolve(e)))
  on('ui.render', { component: 'Pane', requestId: REVIEW_PANE }, ($, e) => drawReview($.ui.resolve(e)))
  on('ui.render', { component: 'Pane', requestId: TASKS_PANE }, ($, e) => drawTasks($.ui.resolve(e)))

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey || !isBandWanted()) return next(e)

    return drawBand($.ui.resolve(e))
  })
}
