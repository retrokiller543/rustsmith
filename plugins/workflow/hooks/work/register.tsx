import type { EngineInterface, Register, Timer } from 'claude-code'

import { messageOf } from './errors'
import { decidedNote, isReviewer, reviewerStarted, takeOrder } from './findings/report'
import { refreshForge } from './forge'
import { readExpanded, toggleExpanded } from './inbox/expanded'
import { INBOX_PANE, noticeInbox, registerInboxHooks, registerInboxTools } from './inbox/register'
import { refreshLocal, rememberStart } from './local'
import { setStoresQuestions, storesQuestions } from './inbox/store'
import type { Checkout } from './state'
import { checkoutAt } from './state'
import { checkoutIn, forgetFinishedRuns, runEnded, runStarted, runUsedTool, tierOf } from './runs'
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
  inbox: { id: INBOX_PANE, title: 'Needs you' },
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

async function refreshLocalState($: EngineInterface) {
  await refreshLocal($)
  await syncWatch($)
  await noticeInbox($)
}

async function refreshEverything($: EngineInterface) {
  await refreshLocalState($)
  await refreshForge($)
}

function startTimers($: EngineInterface) {
  localTimer ??= $.clock.every(LOCAL_EVERY_MS, () => {
    forgetFinishedRuns()
    void refreshLocalState($).catch(ignore)
  })
  forgeTimer ??= $.clock.every(FORGE_EVERY_MS, () => void refreshForge($).catch(ignore))
}

/** The checkout the session works in, after a refresh; why the refresh failed when it did, so a failure is not taken for "no repository". */
async function sessionHome($: EngineInterface): Promise<{ home: Checkout | null; failure: string | null }> {
  const failure = await refreshLocal($).then(() => null, (error: unknown) => messageOf(error))

  return { home: failure === null ? checkoutAt(await $.session.cwd()) : null, failure }
}

function isSwitchWord(word: string | undefined): word is 'on' | 'off' | undefined {
  return word === undefined || word === 'on' || word === 'off'
}

/** Sets the repository's questions switch when a state is given, and says what it now is. */
async function describeSwitch($: EngineInterface, repo: string, word: 'on' | 'off' | undefined): Promise<string> {
  if (word !== undefined) await setStoresQuestions($, repo, word === 'on')

  return `Questions for ${repo} are ${(await storesQuestions($, repo)) ? 'written to files in the project (on)' : 'kept in memory only (off); questions already in files still show'}.`
}

/** Answers `/work questions [on|off]`: sets the session's repository when given a state, and says what it now is. */
async function questionsSwitch($: EngineInterface, word: string | undefined): Promise<string> {
  const isWord = isSwitchWord(word)
  const { home, failure } = isWord ? await sessionHome($) : { home: null, failure: null }

  if (!isWord) return 'Usage: /work questions [on | off]'

  if (failure !== null) return `The questions setting cannot be read: the refresh failed (${failure}).`

  if (home === null) return 'Not in a git repository: the questions setting cannot be found for this session.'

  return describeSwitch($, home.repo, word)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    rememberStart(e.cwd)
    await $.command.register({
      name: COMMAND,
      description: 'Open the work sidebar: what needs you, worktrees and pull requests, reviews and gates, and plan tasks',
      argumentHint: '[inbox | work | review | tasks | questions [on | off]]',
    })
    void refreshEverything($).catch(ignore)
    startTimers($)
    await registerInboxTools($).catch(ignore)

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    const words = e.args.trim().split(/\s+/)
    const shown = TABS[e.args.trim() || 'work']

    if (words[0] === 'questions') return { text: await questionsSwitch($, words[1]) }

    if (shown === undefined) return { text: `Usage: /work [${Object.keys(TABS).join(' | ')}]` }

    await refreshEverything($).catch(ignore)

    for (const tab of Object.values(TABS)) await $.ui.open({ id: tab.id, title: tab.title })

    const opened = await $.ui.open({ id: shown.id, title: shown.title, focus: true })

    return { text: opened.isPlaced ? `Work sidebar opened on ${shown.title}.` : `Work sidebar not shown: ${opened.reason}` }
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const tier = tierOf(e.subagentType)
    const reviewed = isReviewer(e.subagentType) ? checkoutIn(e.prompt) : null
    const note = reviewed === null ? null : decidedNote(checkoutAt(reviewed)?.records.decisions ?? [])
    const result = await next(note === null ? e : { ...e, prompt: `${e.prompt}\n\n${note}` })

    if (tier !== null && result.agentId !== undefined) {
      runStarted($, result.agentId, tier, e, result.model ?? e.model ?? e.parentModel)
    }

    if (isReviewer(e.subagentType) && result.agentId !== undefined) reviewerStarted(result.agentId, e.subagentType, reviewed)

    return result
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const order = takeOrder(e.agentId)

    runEnded($, e.agentId, e.status)

    return next(order === null ? e : { ...e, text: order })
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
    void (wasStale ? refreshEverything($) : refreshLocalState($)).catch(ignore)

    return result
  })

  registerInboxHooks(on)
  on('ui.render', { component: 'Pane', requestId: WORK_PANE }, ($, e) => drawPane($.ui.resolve(e)))
  on('ui.render', { component: 'Pane', requestId: REVIEW_PANE }, async ($, e) => drawReview($.ui.resolve(e), await readExpanded($), key => void toggleExpanded($, key)))
  on('ui.render', { component: 'Pane', requestId: TASKS_PANE }, ($, e) => drawTasks($.ui.resolve(e)))

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.props.hasSurvey || !isBandWanted()) return next(e)

    return drawBand($.ui.resolve(e))
  })
}
