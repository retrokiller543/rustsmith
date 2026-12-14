import type { EngineInterface } from 'claude-code'

import { COMMON_DIR, replyFor, ROOT, type Reply } from './fixtures'
import { listedForHead } from './gh-kit'

/** The branch the tests make a worktree for, and the folder and commands that go with it. */
export const BRANCH = 'feat/x/1-a'
export const WORKTREES = '/work/app-worktrees'
export const FOLDER = `${WORKTREES}/feat+x+1-a`
export const TREE = '/w/t'
export const PATH = 'docs/plans/p/plan.md'
export const PLAN_DIR = `${TREE}/docs/plans/p`
export const LIST = 'git worktree list --porcelain -z'
export const SHOW = `git show-ref --verify --quiet refs/heads/${BRANCH}`
export const ADD_NEW = `git worktree add -q --no-track -b ${BRANCH} -- ${FOLDER} master`
export const ADD_OLD = `git worktree add -q -- ${FOLDER} ${BRANCH}`
export const STATUS = `git status --porcelain -- ${PATH}`
export const ORIGIN_HEAD = 'git symbolic-ref refs/remotes/origin/HEAD'
export const STRICT_ORIGIN_HEAD = 'git symbolic-ref --quiet refs/remotes/origin/HEAD'
export const STAGING: Record<string, Reply> = { 'git add': {}, 'git commit': {}, [STATUS]: { stdout: `A  ${PATH}\n` } }

/** What `git worktree list --porcelain -z` prints for these entries: each field ends with a NUL, each entry with another. */
export function listing(...entries: string[][]): string {
  return entries.map(fields => `${fields.join('\0')}\0\0`).join('')
}

/** The replies of a git before 2.36, which does not know `-z`: the same listing with line breaks, as it prints it without. */
export function oldGit(listed: string): Record<string, Reply> {
  return { [LIST]: { exitCode: 129, stderr: 'error: unknown switch `z\'' }, [LIST.slice(0, -' -z'.length)]: { stdout: listed.replaceAll('\0', '\n') } }
}

/** One entry of that listing. */
export function entry(path: string, branch: string, ...marks: string[]): string[] {
  return [`worktree ${path}`, 'HEAD abc', `branch refs/heads/${branch}`, ...marks]
}

export const MAIN = entry(ROOT, 'master')
export const OWN: Record<string, Reply> = { [COMMON_DIR]: { stdout: `${ROOT}/.git\n` }, 'git symbolic-ref HEAD': { stdout: `refs/heads/${BRANCH}\n` } }

/** A name listed in a folder, as `$.fs.list` shows it. */
export type Listed = { name: string; isLink: boolean }

/** What a stub engine's file system holds: the folders that exist (by real path), the links (path to real path), and the names `list` shows in a folder. */
export type Disk = { dirs: string[]; links: Record<string, string>; names: Record<string, Listed[]> }

/** A stub engine, the commands it was asked to run, its file operations, the files it holds, and the disk a test may change as the engine runs. */
export type Stub = { $: EngineInterface; calls: string[]; ops: string[]; files: Map<string, string>; timeouts: Map<string, number | undefined>; disk: Disk; hooks: { afterWrite?: () => void; statFails?: string } }

/** The part of the engine the module uses: commands answered by their leading words (one with no reply fails), and a small file system over `disk`. */
export function stub(replies: Record<string, Reply>, disk: Partial<Disk> = {}, commandsIn: Record<string, Record<string, Reply>> = {}): Stub {
  const calls: string[] = []
  const ops: string[] = []
  const files = new Map<string, string>()
  const timeouts = new Map<string, number | undefined>()
  const hooks: Stub['hooks'] = {}
  const state: Disk = { dirs: [TREE, '/elsewhere/tree', ...(disk.dirs ?? [])], links: disk.links ?? {}, names: disk.names ?? {} }
  const realOf = (path: string) => {
    const link = Object.keys(state.links)
      .filter(from => path === from || path.startsWith(`${from}/`))
      .sort((a, b) => b.length - a.length)[0]

    return link === undefined ? path : `${state.links[link]}${path.slice(link.length)}`
  }
  const isThere = (path: string) => files.has(realOf(path)) || state.dirs.includes(realOf(path))
  const run = async (argv: readonly string[], init?: { timeoutMs?: number; cwd?: string }) => {
    const line = argv.join(' ')
    const reply = listedForHead(line, replyFor(commandsIn[init?.cwd ?? ''] ?? {}, argv) ?? replyFor(replies, argv) ?? { exitCode: 127 })

    calls.push(line)
    timeouts.set(line, init?.timeoutMs)

    return { exitCode: reply.exitCode ?? 0, stdout: reply.stdout ?? '', stderr: reply.stderr ?? '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  const write = async (path: string, text: string, options?: { ifVersion?: number }) => {
    ops.push(`write ${path} ifVersion=${options?.ifVersion}`)

    if (options?.ifVersion === 0 && isThere(path)) return { isSet: false, version: 1 }

    files.set(realOf(path), text)
    hooks.afterWrite?.()

    return options === undefined ? undefined : { isSet: true, version: 1 }
  }
  const rename = async (from: string, to: string) => {
    ops.push(`rename ${from} ${to}`)
    files.set(realOf(to), files.get(realOf(from)) ?? '')
    files.delete(realOf(from))
  }
  const remove = async (path: string) => {
    ops.push(`remove ${path}`)

    if (!files.delete(realOf(path))) throw new Error(`remove ${path} failed: ENOENT`)
  }
  const exists = async (path: string) => isThere(path)
  const stat = async (path: string) => {
    if (hooks.statFails !== undefined) throw new Error(hooks.statFails)

    if (!isThere(path)) throw new Error(`stat ${path} failed: ENOENT`)

    return { kind: 'dir', size: 0, mtimeMs: 0, isLink: path in state.links, version: 1, realPath: realOf(path) }
  }
  const list = async (path: string) => (state.names[path] ?? []).map(name => ({ ...name, kind: 'other', size: 0, mtimeMs: 0 }))
  const fs = { write, rename, remove, exists, stat, list }

  return { $: { process: { run }, fs } as unknown as EngineInterface, calls, ops, files, timeouts, disk: state, hooks }
}

/** A stub whose folder for the worktrees exists beside the project, with `names` listed in it. */
export function withFolder(replies: Record<string, Reply>, names: string[] = [], links: Record<string, string> = {}) {
  return stub(replies, { dirs: ['/work', WORKTREES, '/elsewhere/folder'], links, names: { [WORKTREES]: names.map(name => ({ name, isLink: false })) } })
}

export const NEW_BRANCH: Record<string, Reply> = { [LIST]: { stdout: listing(MAIN) }, [SHOW]: { exitCode: 1 }, [ADD_NEW]: {} }
