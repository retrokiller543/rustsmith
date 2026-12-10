import type { EngineInterface } from 'claude-code'

const RECORDS_DIR = '.tasks'
export const DETACHED = 'detached'
const EXCLUDE_LINE = `/${RECORDS_DIR}/`
const TIMEOUT_MS = 20_000

/** The folder holding a worktree's records of every branch. */
export function recordsRoot(worktree: string): string {
  return `${worktree}/${RECORDS_DIR}`
}

/** The folder name a branch's records live under: the branch with `/` as `+`. */
export function branchFolder(branch: string): string {
  return branch.replaceAll('/', '+')
}

/** Where a worktree keeps its records for a branch: `.tasks/<branch, / as +>`, or `.tasks/detached`. */
export function recordsDir(worktree: string, branch: string | null): string {
  return `${recordsRoot(worktree)}/${branch === null ? DETACHED : branchFolder(branch)}`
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

/** Keeps `.tasks/` out of git through the repository's `info/exclude`, as `workflow:review-gate` does; rejects when git cannot name the repository's common directory or the file cannot be read or written. */
export async function excludeRecords($: EngineInterface, worktree: string) {
  const common = (await capture($, ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], worktree))?.trim()

  if (common === undefined || common === '') throw new Error(`git could not name the common directory of ${worktree}`)

  const path = `${common}/info/exclude`
  const current = (await $.fs.exists(path)) ? await $.fs.read(path) : ''

  if (current.split('\n').some(line => line.trim() === EXCLUDE_LINE || line.trim() === RECORDS_DIR)) return

  await $.fs.write(path, `${current}${current === '' || current.endsWith('\n') ? '' : '\n'}${EXCLUDE_LINE}\n`)
}

/** Writes a file whole through a temporary one, so a reader never sees half of it; a failed write or move removes the temporary file and rejects with its own error; a failed removal is ignored, since the move's error is the one that matters. */
export async function writeWhole($: EngineInterface, path: string, text: string) {
  const temporary = `${path}.tmp`

  await $.fs
    .write(temporary, text)
    .then(() => $.fs.rename(temporary, path))
    .catch(async error => {
      await $.fs.remove(temporary).catch(() => undefined)

      throw error
    })
}

/** Writes a record whole, through a temporary file, so a reader never sees half of one. */
export async function writeRecord($: EngineInterface, worktree: string, branch: string | null, name: string, value: unknown) {
  const path = `${recordsDir(worktree, branch)}/${name}`

  await excludeRecords($, worktree).catch(() => undefined)
  await writeWhole($, path, `${JSON.stringify(value, null, 2)}\n`)
}
