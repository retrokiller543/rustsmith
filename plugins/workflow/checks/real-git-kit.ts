import { mock } from 'bun:test'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import type { EngineInterface } from 'claude-code'

mock.module('claude-code', () => ({ atom: (value: unknown) => ({ value }), read: () => undefined, update: () => undefined }))

const { addWorktree } = await import('../hooks/work/items/git')

/** What the real-git checks share: real repositories in temporary folders and the engine's process and file parts on node. Importing it replaces `claude-code` for the file that does, so import it before the code under check. */

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Check',
  GIT_AUTHOR_EMAIL: 'check@example.invalid',
  GIT_COMMITTER_NAME: 'Check',
  GIT_COMMITTER_EMAIL: 'check@example.invalid',
}
/** The environment every command here runs with: this one's without its `GIT_*` variables, since an inherited GIT_DIR or GIT_INDEX_FILE, as a git hook sets them, would lead git to another repository. */
const ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), ...GIT_ENV }
export const PLAN_PATH = 'docs/plans/p/plan.md'
export const TICKED_PLAN = '- [x] **T1 — A** — done when: x\n'
export const REPO_ROOT = path.resolve(import.meta.dir, '../../..')
const folders: string[] = []

/** A directory entry as `$.fs.list` answers it. */
type Entry = { name: string; kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean }

/** What a path is, without following a link at it; null when nothing is there. */
export function lookAt(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

/** The part of the engine that `items/git.ts` and `items/guard.ts` use, on node, with the engine's semantics as its type declarations give them: the mod's store holds `stored`, and an old git is one before 2.36, which does not know `-z` for a listing of worktrees. */
export function engine({ stored = {}, isOld = false }: { stored?: Record<string, unknown>; isOld?: boolean } = {}): EngineInterface {
  const run = async (argv: readonly string[], init?: { cwd?: string; env?: Record<string, string>; stdin?: string }) => {
    if (isOld && argv[1] === 'worktree' && argv.includes('-z')) return { exitCode: 129, stdout: '', stderr: "error: unknown switch `z'", isStdoutTruncated: false, isStderrTruncated: false }

    const result = spawnSync(argv[0] ?? '', argv.slice(1), { cwd: init?.cwd, encoding: 'utf8', env: { ...ENV, ...init?.env }, input: init?.stdin })

    return { exitCode: result.status ?? 127, stdout: result.stdout ?? '', stderr: result.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  const stat = async (target: string, options?: { resolve?: boolean }) => {
    try {
      const own = fs.statSync(target)

      return {
        kind: own.isDirectory() ? 'dir' : 'file',
        size: own.size,
        mtimeMs: own.mtimeMs,
        isLink: fs.lstatSync(target).isSymbolicLink(),
        version: 1,
        ...(options?.resolve === true ? { realPath: fs.realpathSync(target) } : {}),
      }
    } catch {
      throw new Error(`stat ${target} failed: ENOENT`)
    }
  }
  const list = async (target: string): Promise<Entry[]> =>
    fs.readdirSync(target, { withFileTypes: true }).map(entry => ({
      name: entry.name,
      kind: entry.isSymbolicLink() ? 'other' : entry.isDirectory() ? 'dir' : 'file',
      size: 0,
      mtimeMs: 0,
      isLink: entry.isSymbolicLink(),
    }))
  const write = async (target: string, text: string, options?: { ifVersion?: number }) => {
    const there = lookAt(target)

    if (options?.ifVersion === 0 && there !== null) return { isSet: false, version: 1 }

    if (there !== null && !there.isFile()) throw new Error(`write ${target} failed: ELOOP`)

    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, text)

    return options === undefined ? undefined : { isSet: true, version: 1 }
  }
  const remove = async (target: string) => {
    const there = lookAt(target)

    if (there === null) throw new Error(`remove ${target} failed: ENOENT`)

    if (there.isDirectory()) fs.rmdirSync(target)
    else fs.unlinkSync(target)
  }
  const fsShim = {
    exists: async (target: string) => fs.existsSync(target),
    read: async (target: string) => fs.readFileSync(target, 'utf8'),
    stat,
    list,
    write,
    remove,
    rename: async (from: string, to: string) => fs.renameSync(from, to),
  }

  return { process: { run }, fs: fsShim, store: { get: async (key: string) => stored[key] } } as unknown as EngineInterface
}

/** Runs git in a directory and answers its trimmed output; throws when git fails. */
export function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV })

  if (result.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd} failed: ${result.stderr}`)

  return result.stdout.trim()
}

/** Whether git fails for these arguments in a directory. */
export function gitFails(cwd: string, ...args: string[]): boolean {
  return spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV }).status !== 0
}

/** A fresh repository with one commit on master, inside a fresh temporary folder that is removed after the test, whether it failed or not. */
export function repository(name = 'app'): { root: string; repo: string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'real-git-')))
  const repo = path.join(root, name)

  folders.push(root)
  fs.mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'master')
  fs.writeFileSync(path.join(repo, 'README'), 'x\n')
  git(repo, 'add', 'README')
  git(repo, 'commit', '-q', '-m', 'first')

  return { root, repo }
}

/** Makes `origin` of `repo` a bare clone of it beside it, in `root`. */
export function addOrigin(root: string, repo: string) {
  git(root, 'clone', '-q', '--bare', repo, `${root}/origin.git`)
  git(repo, 'remote', 'add', 'origin', `${root}/origin.git`)
}

/** Writes the plan with its task ticked to its path in `tree`. */
export function writePlan(tree: string) {
  fs.mkdirSync(path.join(tree, 'docs/plans/p'), { recursive: true })
  fs.writeFileSync(path.join(tree, PLAN_PATH), TICKED_PLAN)
}

/** Commits the plan with its task ticked in `repo`. */
export function commitTickedPlan(repo: string) {
  writePlan(repo)
  git(repo, 'add', PLAN_PATH)
  git(repo, 'commit', '-q', '-m', 'plan')
}

/** The worktree `addWorktree` made, or a failure of the test naming why not. */
export async function worktreeOf(repo: string, branch: string, base = 'master'): Promise<string> {
  const result = await addWorktree(engine(), repo, branch, base)

  if (!result.ok) throw new Error(result.reason)

  return result.worktree
}

/** Removes the folders the test made; each file of checks registers it with `afterEach`, since a hook of this kit would run for the first file that imports it only. */
export function removeFolders() {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
}
