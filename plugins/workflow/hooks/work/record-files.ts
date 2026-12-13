import type { EngineInterface } from 'claude-code'

import { collapsePath } from './tasks/plan-path'

const RECORDS_DIR = '.tasks'
export const DETACHED = 'detached'
const EXCLUDE_LINE = `/${RECORDS_DIR}/`
const TIMEOUT_MS = 20_000
const ECHOED = '--path-format=absolute\n'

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

/** A record's text as JSON; null when it is not JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

/** A record as JSON; null when it is missing, cannot be read or is not JSON, all of which a reader treats as no record. */
export async function readJson($: EngineInterface, path: string): Promise<unknown> {
  return $.fs.read(path).then(parseJson, () => null)
}

/** Runs a command in a directory, with `env` added to its environment when given; its output, or null when it failed, was cut short or could not run. */
export async function capture($: EngineInterface, argv: readonly string[], cwd: string, env?: Record<string, string>): Promise<string | null> {
  try {
    const run = await $.process.run(argv, env === undefined ? { cwd, timeoutMs: TIMEOUT_MS } : { cwd, timeoutMs: TIMEOUT_MS, env })

    return run.exitCode === 0 && !run.isStdoutTruncated ? run.stdout : null
  } catch {
    return null
  }
}

/** The first output of a command, trimmed; null when it printed nothing, failed or could not run. */
export async function captureLine($: EngineInterface, argv: readonly string[], cwd: string, env?: Record<string, string>): Promise<string | null> {
  return (await capture($, argv, cwd, env))?.trim() || null
}

/** The commit a worktree's HEAD names; null when git cannot read it. */
export async function headOf($: EngineInterface, worktree: string): Promise<string | null> {
  return captureLine($, ['git', 'rev-parse', 'HEAD'], worktree)
}

/** Whether a parsed value is a JSON object (or array), so its fields may be read as unknown. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** A path made absolute from a folder, with `.` and `..` resolved. */
function resolveFrom(folder: string, path: string): string {
  return collapsePath(path.startsWith('/') ? path : `${folder}/${path}`)
}

/** The absolute path of the git directory every worktree of a path's repository shares, or null when git cannot name it; git before 2.31 echoes `--path-format` and prints the path relative to the folder, which is made absolute here. */
export async function commonDirOf($: EngineInterface, path: string): Promise<string | null> {
  const out = (await capture($, ['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], path))?.trim()
  const dir = out?.startsWith(ECHOED) === true ? out.slice(ECHOED.length).trim() : out

  return dir === undefined || dir === '' ? null : resolveFrom(path, dir)
}

/** Why the mod refuses to work on a worktree an agent named: null when it belongs to the repository of the session's directory. */
export async function foreignWorktree($: EngineInterface, worktree: string): Promise<string | null> {
  const cwd = await $.session.cwd()
  const mine = await commonDirOf($, cwd)
  const theirs = await commonDirOf($, worktree)

  if (mine === null) return `git could not name the repository of this session's directory ${cwd}.`

  return mine === theirs ? null : `${worktree} is not a worktree of this session's repository.`
}

/** Keeps `.tasks/` out of git through the repository's `info/exclude`, as `workflow:review-gate` does; rejects when git cannot name the repository's common directory or the file cannot be read or written. */
export async function excludeRecords($: EngineInterface, worktree: string) {
  const common = await commonDirOf($, worktree)

  if (common === null) throw new Error(`git could not name the common directory of ${worktree}`)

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

/** The exact text a record is written as. */
export function recordText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

/** Writes a record's text whole, through a temporary file, so a reader never sees half of one. */
export async function writeRecordText($: EngineInterface, worktree: string, branch: string | null, name: string, text: string) {
  await excludeRecords($, worktree).catch(() => undefined)
  await writeWhole($, `${recordsDir(worktree, branch)}/${name}`, text)
}

/** Writes a record whole, through a temporary file, so a reader never sees half of one. */
export async function writeRecord($: EngineInterface, worktree: string, branch: string | null, name: string, value: unknown) {
  await writeRecordText($, worktree, branch, name, recordText(value))
}
