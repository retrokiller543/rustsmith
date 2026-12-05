import type { EngineInterface } from 'claude-code'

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

export async function runJson<T>($: EngineInterface, argv: readonly string[], cwd?: string): Promise<T> {
  const command = argv.slice(0, 2).join(' ')
  let result

  try {
    result = await $.process.run(argv, { cwd, timeoutMs: TIMEOUT_MS })
  } catch {
    throw new CliError(command, 'could not start')
  }

  if (result.exitCode !== 0) {
    throw new CliError(command, result.stderr.trim().split('\n')[0] || `exit ${result.exitCode}`)
  }

  try {
    return JSON.parse(result.stdout) as T
  } catch {
    throw new CliError(command, 'printed something other than JSON')
  }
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
