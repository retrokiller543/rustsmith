import type { EngineInterface } from 'claude-code'

import { messageOf } from '../errors'

/** What `$.process.run` answers for a command that ran to its end: its exit code and what it printed. */
type ProcessRun = Awaited<ReturnType<EngineInterface['process']['run']>>

/** Whether the person's sandbox is on: their Bash rule for a command then allowed it inside the sandbox, not on the host. Rejects when the settings cannot be read, since a command must never run outside a sandbox the person asked for. */
async function isSandboxOn($: EngineInterface): Promise<boolean> {
  const sandbox = await $.settings.read({ key: 'sandbox' }).catch((error: unknown) => {
    throw new Error(`the settings could not be read to see whether the sandbox is on: ${messageOf(error)}`)
  })

  return typeof sandbox === 'object' && sandbox !== null && (sandbox as { enabled?: unknown }).enabled === true
}

/** Runs a check command with `sh -c` in a folder, inside the sandbox when the person has it on; answers what `$.process.run` answers and rejects as it does, also when the sandbox is on and unavailable or the settings cannot be read, so that nothing runs outside it. */
export async function runCheckCommand($: EngineInterface, command: string, folder: string, timeoutMs: number): Promise<ProcessRun> {
  const options = { cwd: folder, timeoutMs }

  return $.process.run(['sh', '-c', command], (await isSandboxOn($)) ? { ...options, sandbox: true } : options)
}
