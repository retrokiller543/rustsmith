import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'
import { safeLine } from '../ship/model'
import type { SetupFlow } from '../../../types'
import { runCheckCommand } from './check'
import { blankAsNone, DEFAULT_CONFIG, isPlainLine, withDefaults, type Config } from './model'
import { baseOf, ConfigRefusal, configPath, loadConfig, saveConfig } from './store'

const CHECK_TIMEOUT_MS = 120_000
const SHOWN_CHARS = 400
const SETUP_SKILL = 'workflow:setup'

/** What `write_config` takes. */
export const WRITE_SCHEMA = {
  type: 'object',
  properties: {
    commit: {
      type: 'string',
      description: 'checks.commit: the command that must pass before an implementer commits, run with sh -c: once now in the base checkout, later in the worktree of the task. An empty string means none. Left out: the value the file has now, else none.',
    },
  },
}

const flow = atom({ plugin: 'workflow', key: 'setup' } as const, 'closed' as SetupFlow)

/** What a write is prepared as: where to write, the config to write over the one found (null when there was no file), and the command to check first. */
export type Prepared = { folder: string; base: string; config: Config; found: Config | null; command: string | null }

/** The flow's state, which says what opened it. */
export async function flowState($: EngineInterface): Promise<SetupFlow> {
  return read($, flow)
}

/** Whether the setup flow is open: the person ran `/work setup`, or the main conversation loaded the skill, and no file was written since. */
export async function isSetupOpen($: EngineInterface): Promise<boolean> {
  return (await flowState($)) !== 'closed'
}

/** Opens the flow, and asks for the tool list again so that `write_config` is in it. */
export async function openSetup($: EngineInterface, by: 'command' | 'skill') {
  await update($, flow, current => (by === 'skill' && current !== 'closed' ? current : by))
  $.ui.invalidate('tool.list')
}

/** Notes that the session was woken to go on with a setup the skill opened. */
export async function markWoken($: EngineInterface) {
  await update($, flow, current => (current === 'skill' ? 'woken' : current))
}

/** Closes the flow, and asks for the tool list again so that `write_config` leaves it. */
export async function closeSetup($: EngineInterface) {
  await update($, flow, () => 'closed')
  $.ui.invalidate('tool.list')
}

/** Whether a `Skill` call names the setup skill. */
export function isSetupSkill(skill: unknown): boolean {
  return typeof skill === 'string' && skill.trim().replace(/^\//u, '') === SETUP_SKILL
}

/** What a command printed, the end of it, as one safe line: the failure is usually at the end. */
function shown(output: string): string {
  const line = safeLine(output)

  return line.length > SHOWN_CHARS ? `…${line.slice(-SHOWN_CHARS)}` : line
}

/** Runs the check once in the base checkout, in the sandbox when the person has it on; refuses with its output when it fails, cannot start or runs out of time. */
async function runCheck($: EngineInterface, command: string, base: string) {
  const run = await runCheckCommand($, command, base, CHECK_TIMEOUT_MS).catch((error: unknown) => {
    throw new ConfigRefusal(`The check could not run: ${safeLine(messageOf(error))}. Nothing was written.`)
  })

  if (run.exitCode !== 0) throw new ConfigRefusal(`The check failed with exit ${run.exitCode}: ${shown(`${run.stdout}\n${run.stderr}`)}. Nothing was written; ask the person for another command.`)
}

/** The command of a call: undefined when it is left out, null for none; a string says why it is refused, since the text the person is shown must be what runs. */
function commandOf(raw: unknown): string | null | undefined | { problem: string } {
  if (raw === undefined) return undefined

  if (typeof raw !== 'string') return { problem: 'commit must be a string; an empty one means no check.' }

  const command = raw.trim()

  if (!isPlainLine(command)) return { problem: 'commit must be one line without tabs, control, invisible or look-alike space characters.' }

  return blankAsNone(command)
}

/** What a `write_config` call comes to; refuses a subagent, a call outside the flow, a bad input and a file that cannot be read. Both the check of the call and its run start here. */
export async function prepareWrite($: EngineInterface, input: Record<string, unknown>, agentId: string | undefined): Promise<Prepared> {
  const given = commandOf(input.commit)

  if (agentId !== undefined) throw new ConfigRefusal('write_config is for the main conversation; a subagent cannot call it.')

  if (typeof given === 'object' && given !== null) throw new ConfigRefusal(given.problem)

  if (!(await isSetupOpen($))) throw new ConfigRefusal(`write_config works only while the setup runs: load the skill ${SETUP_SKILL}, which asks the person first.`)

  const folder = await $.session.cwd()
  const base = await baseOf($, folder)
  const found = await loadConfig($, folder)
  const config = withDefaults({ commit: given }, found ?? DEFAULT_CONFIG)

  if (config.checks.commit !== null && !isPlainLine(config.checks.commit)) throw new ConfigRefusal(`${configPath(base)} holds a command that is not one line without tabs, control, invisible or look-alike space characters; fix it by hand, or give commit.`)

  return { folder, base, config, found, command: config.checks.commit }
}

/** What the person is shown, and what a run must match: the command and the checkout it runs in. */
export function snapshotOf({ command, base }: Prepared): string {
  return JSON.stringify({ command, base })
}

/** Answers a `write_config` call: runs the check once, writes the file and ends the flow. */
export async function runWriteConfig($: EngineInterface, prepared: Prepared): Promise<string> {
  const { folder, base, config, found, command } = prepared

  if (command !== null) await runCheck($, command, base)

  const path = await saveConfig($, folder, config, found)

  await closeSetup($)

  return `Wrote ${path}: checks.commit is ${command === null ? 'none' : safeLine(command)}. The setup is over.`
}
