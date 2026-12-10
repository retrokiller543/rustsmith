import type { EngineInterface } from 'claude-code'

const RECORDS_DIR = '.tasks'
const DETACHED = 'detached'
const EXCLUDE_LINE = `/${RECORDS_DIR}/`
const TIMEOUT_MS = 20_000

/** Where a worktree keeps its records for a branch: `.tasks/<branch, / as +>`, or `.tasks/detached`. */
export function recordsDir(worktree: string, branch: string | null): string {
  return `${worktree}/${RECORDS_DIR}/${branch === null ? DETACHED : branch.replaceAll('/', '+')}`
}

export async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path)) as unknown
  } catch {
    return null
  }
}

/** Runs a command in a directory; its output, or null when it failed, was cut short or could not run. */
export async function capture($: EngineInterface, argv: readonly string[], cwd: string): Promise<string | null> {
  try {
    const run = await $.process.run(argv, { cwd, timeoutMs: TIMEOUT_MS })

    return run.exitCode === 0 && !run.isStdoutTruncated ? run.stdout : null
  } catch {
    return null
  }
}

/** Keeps `.tasks/` out of git through the repository's `info/exclude`, as `workflow:review-gate` does. */
async function excludeRecords($: EngineInterface, worktree: string) {
  const common = (await capture($, ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], worktree))?.trim()
  const path = `${common}/info/exclude`
  const current = common === undefined || common === '' ? null : await $.fs.read(path).catch(() => '')

  if (current === null || current.split('\n').some(line => line.trim() === EXCLUDE_LINE || line.trim() === RECORDS_DIR)) return

  await $.fs.write(path, `${current}${current === '' || current.endsWith('\n') ? '' : '\n'}${EXCLUDE_LINE}\n`)
}

/** Writes a record whole, through a temporary file, so a reader never sees half of one. */
export async function writeRecord($: EngineInterface, worktree: string, branch: string | null, name: string, value: unknown) {
  const path = `${recordsDir(worktree, branch)}/${name}`

  await excludeRecords($, worktree).catch(() => undefined)
  await $.fs.write(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`)
  await $.fs.rename(`${path}.tmp`, path)
}
