import type { EngineInterface, On } from 'claude-code'

import { messageOf, TOO_LONG } from '../errors'
import { readQuestions } from '../inbox/questions'
import { approvals } from '../approvals'
import { CliError } from '../cli'
import { landing, refusal, type Refusal } from '../items/guard'
import { folded } from '../one-line'
import { safeLine } from '../ship/model'
import { writtenPath } from '../tasks/plan-path'
import { flowState, isSetupOpen, isSetupSkill, markWoken, openSetup, prepareWrite, runWriteConfig, snapshotOf, WRITE_SCHEMA, type Prepared } from './setup'
import { baseOf, ConfigRefusal, configPath, isConfigPath } from './store'

const WRITE_TOOL = 'write_config'
const WRITE_NAME = 'mcp__workflow__write_config'
const CHANGED = 'write_config refused: the command or the checkout changed after the person was shown it, or it was not shown; nothing was run or written. Call write_config again.'
const WAKE_DELAY_MS = 10
const CONTINUE_TEXT = 'The skill workflow:setup opened the setup in the turn that just ended, and write_config has joined the tools. Go on with the setup: ask what is still open, then call write_config.'
const WAKE_TEXT = 'The person ran /work setup: load the skill workflow:setup and set up the workflow for this project.'
const CHANGE = 'To change it, load the skill workflow:setup: it asks the person and then calls write_config, which checks the command and writes the file. The person can also edit it by hand.'

/** A verdict of `tool.check`. */
type ToolVerdict = Awaited<ReturnType<EngineInterface['tool']['check']>>

const approved = approvals()

/** Registers `write_config`, which `tool.list` hides until the setup flow is open. */
export async function registerConfigTool($: EngineInterface) {
  await $.tool.register({
    name: WRITE_TOOL,
    description: 'Write .claude/workflow.toml in the base checkout from what the person answered in the setup flow, after running the commit check once. Usable only while the setup runs, from the main conversation.',
    inputSchema: WRITE_SCHEMA,
  })
}

/** Where the config of the base checkout of the repository a folder is in really is, every link followed; null when the folder is in none. */
async function configLanding($: EngineInterface, folder: string): Promise<string | null> {
  try {
    return await landing($, configPath(await baseOf($, folder)))
  } catch (error) {
    if (error instanceof ConfigRefusal) return null

    throw error
  }
}

/** The refusal of a Write or Edit of the project's config, whatever name or link it goes through, also a link that leads the config's own place elsewhere; null for any other file. */
async function configRefusal($: EngineInterface, file_path: string): Promise<Refusal | null> {
  const spelled = await writtenPath($, file_path)
  const landed = await landing($, spelled)
  const homes = await Promise.all([await $.session.cwd(), landed.slice(0, landed.lastIndexOf('/')) || '/'].map(folder => configLanding($, folder)))
  const isConfig = isConfigPath(spelled) || isConfigPath(landed) || homes.some(home => home !== null && folded(home) === folded(landed))

  return isConfig ? held(file_path) : null
}

/** The refusal of a call that could not be judged, when its file is named like the config; null when it is not. */
async function guarded($: EngineInterface, file_path: string): Promise<Refusal | null> {
  try {
    return await configRefusal($, file_path)
  } catch (error) {
    return isConfigPath(file_path) ? refusal(`${file_path} is the project's config, and that could not be checked: ${messageOf(error)}.`) : null
  }
}

/** The answer a refusal of the tool comes to, as one safe line; other failures are rethrown. */
function reasonOf(error: unknown): string {
  if (error instanceof ConfigRefusal || error instanceof CliError) return safeLine(error.message)

  throw error
}

/** What the person is asked: the whole command, where it runs now and later, and that it is saved and runs again before every implementer commit. */
function askText({ command, base }: Prepared): string {
  return `write_config will run this command now in ${base}, and save it to .claude/workflow.toml, where it runs later in the worktree of the task, on the files the implementer changed, before every implementer commit without asking again:\n${command ?? ''}`
}

/** The verdict for a `write_config` call: a refusal the tool gives, the person's own Bash rule for the command it would run (an allow of a mode, a grant or the sandbox is no rule, and asks), and else the one `next` gave. */
async function checkWrite($: EngineInterface, e: { input: unknown; agentId?: string; tool_use_id?: string }, verdict: ToolVerdict): Promise<ToolVerdict> {
  if (verdict.decision === 'deny') return verdict

  const prepared = await prepareWrite($, e.input as Record<string, unknown>, e.agentId).catch((error: unknown) => ({ reason: reasonOf(error) }))

  if ('reason' in prepared) return { decision: 'deny', reason: prepared.reason }

  if (prepared.command === null) return verdict

  const bash = await $.tool.check({ tool: 'Bash', input: { command: prepared.command } })

  if (bash.decision === 'deny') return { decision: 'deny', reason: bash.reason ?? 'the Bash rules deny this command' }

  if (e.tool_use_id !== undefined) approved.remember(e.tool_use_id, snapshotOf(prepared))

  return bash.decision === 'allow' && bash.rule !== undefined ? { decision: 'allow', reason: bash.reason } : { decision: 'ask', reason: askText(prepared) }
}

/** Runs a `write_config` call as it was shown; a refusal is the tool's deny, any other failure rejects. */
async function runWrite($: EngineInterface, input: Record<string, unknown>, e: { agentId?: string; tool_use_id?: string }): Promise<{ result: string } | { deny: string }> {
  const shown = approved.take(e.tool_use_id)

  try {
    const prepared = await prepareWrite($, input, e.agentId)

    if (prepared.command !== null && shown !== snapshotOf(prepared)) return { deny: CHANGED }

    return { result: await runWriteConfig($, prepared) }
  } catch (error) {
    return { deny: reasonOf(error) }
  }
}

/** What a failed opening of the flow does: tells the person in a toast, since the skill loaded but the session will not be woken. */
function opening($: EngineInterface): (error: unknown) => void {
  return error => $.ui.toast(`The setup could not be opened: ${messageOf(error)}`)
}

/** The refusal text for a Write or an Edit of the project's config. */
function held(file_path: string): Refusal {
  return refusal(`${file_path} is the project's config, which the workflow writes itself. ${CHANGE}`)
}

/** Registers the guard of the config for the Write and Edit tools, which take the same `file_path`; a call that could not be judged is refused only for a file named like the config. */
function guardFiles(on: On) {
  on('tool.call', { tool: ['Write', 'Edit'] }, async ($, e, next) => (await guarded($, e.file_path)) ?? next(e)).catch(($, e, next) => (next.called || !isConfigPath(e.file_path) ? next(e) : held(e.file_path)))
}

/**
 * Hooks of the project config: the tool and its list entry, the opening of the flow, and the guard of the file.
 * Registered after the mod's other `tool.run` hooks, and after the freeze: when several hooks of a mod match and
 * one fails, the engine asks the `.catch` of the first, and a hook of this one first changed what a failed `ask_user` says.
 */
export function registerConfigHooks(on: On) {
  on('tool.list', async ($, e, next) => {
    const listed = await next(e)

    return listed.value === undefined || (await isSetupOpen($)) ? listed : { value: listed.value.filter(tool => tool.name !== WRITE_NAME) }
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const result = await next(e)

    if (e.agentId === undefined && isSetupSkill(e.skill) && !('deny' in result)) await openSetup($, 'skill').catch(opening($))

    return result
  }).catch(($, e, next) => next(e))

  guardFiles(on)

  on('tool.check', { tool: WRITE_NAME }, async ($, e, next) => checkWrite($, e, await next(e))).catch(($, e, next) => ({
    decision: 'deny' as const,
    reason: `write_config could not be checked: ${safeLine(next.error.message ?? TOO_LONG)}; nothing was run or written.`,
  }))

  on('tool.run', { tool: WRITE_NAME }, ($, e) => runWrite($, e as Record<string, unknown>, e)).catch(($, e, next) => ({ deny: safeLine(`write_config failed: ${next.error.message ?? TOO_LONG}. Nothing may have been written; read .claude/workflow.toml before calling it again.`) }))
}

/** What a failed wake-up does: tells the person in a toast, since the session then waits for them. */
function failed($: EngineInterface): (error: unknown) => void {
  return error => $.ui.toast(`The setup could not wake the session: ${messageOf(error)}`)
}

/** What `/work setup` does: opens the flow, and wakes the session a moment later, since a command may not submit a prompt itself, with the words to start it, so that the person has nothing else to type. */
export async function startSetup($: EngineInterface): Promise<{ text: string }> {
  try {
    await openSetup($, 'command')
  } catch (error) {
    return { text: `The setup could not be opened: ${safeLine(messageOf(error))}` }
  }

  $.clock.after(WAKE_DELAY_MS, () => void $.prompt.submit({ text: WAKE_TEXT }).catch(failed($)))

  return { text: 'Setting up the workflow for this project: the session reads the project and asks about what it cannot tell.' }
}

/** After a turn of the main conversation that ended with an answer, and in which the skill opened the setup, wakes the session once so that it goes on with `write_config`, which joins the tools only at the next turn; not while a question waits in Needs you, and never after `/work setup`. A turn the person interrupted ends the wait without a wake-up, so that the next answer does not restart a setup they stopped; `write_config` stays usable. A turn that failed changes nothing. A failure raises a toast. */
export async function wakeSetup($: EngineInterface, turn: { agentId?: string; reason: string }) {
  try {
    if (turn.agentId !== undefined || (await flowState($)) !== 'skill') return

    if (turn.reason === 'aborted') return await markWoken($)

    if (turn.reason !== 'answer' || (await readQuestions($)).open.length > 0) return

    await markWoken($)
    void $.prompt.submit({ text: CONTINUE_TEXT }).catch(failed($))
  } catch (error) {
    failed($)(error)
  }
}
