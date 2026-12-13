import type { EngineInterface } from 'claude-code'

import { messageOf } from './errors'
import type { PullRequest } from './state'

const TIMEOUT_MS = 20_000

/** A forge CLI that could not start, exited non-zero or printed something unreadable. */
export class CliError extends Error {
  constructor(
    readonly command: string,
    readonly reason: string,
  ) {
    super(`${command}: ${reason}`)
  }
}

/** A pull request together with the branch it was opened from. */
export type BranchPullRequest = { branch: string; pullRequest: PullRequest }

/** A command's output, with `stdin` as its input when that is given; rejects with a CliError carrying its first stderr line when it fails or prints too much, and the error's own message when it cannot start or is stopped at its timeout, `timeoutMs` (20 seconds unless given). */
export async function runChecked($: EngineInterface, argv: readonly string[], cwd?: string, timeoutMs = TIMEOUT_MS, stdin?: string): Promise<string> {
  const command = argv.slice(0, 2).join(' ')
  let result

  try {
    result = await $.process.run(argv, { cwd, timeoutMs, ...(stdin === undefined ? {} : { stdin }) })
  } catch (error) {
    throw new CliError(command, messageOf(error))
  }

  if (result.exitCode !== 0 || result.isStdoutTruncated) {
    throw new CliError(command, result.stderr.trim().split('\n')[0] || (result.isStdoutTruncated ? 'printed too much' : `exit ${result.exitCode}`))
  }

  return result.stdout
}

export async function runJson<T>($: EngineInterface, argv: readonly string[], cwd?: string): Promise<T> {
  const stdout = await runChecked($, argv, cwd)

  try {
    return JSON.parse(stdout) as T
  } catch {
    throw new CliError(argv.slice(0, 2).join(' '), 'printed something other than JSON')
  }
}

/** The non-empty lines a command prints; rejects with a CliError carrying its first stderr line when it fails or prints too much. */
export async function runLines($: EngineInterface, argv: readonly string[], cwd?: string): Promise<string[]> {
  return (await runChecked($, argv, cwd))
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
}

export async function succeeds($: EngineInterface, argv: readonly string[], cwd?: string): Promise<boolean> {
  try {
    const { exitCode } = await $.process.run(argv, { cwd, timeoutMs: TIMEOUT_MS })

    return exitCode === 0
  } catch {
    return false
  }
}

export async function readText($: EngineInterface, argv: readonly string[], cwd?: string): Promise<string | null> {
  try {
    const { exitCode, stdout } = await $.process.run(argv, { cwd, timeoutMs: TIMEOUT_MS })

    return exitCode === 0 ? stdout.trim() : null
  } catch {
    return null
  }
}
