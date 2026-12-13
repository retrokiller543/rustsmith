import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { addWorktree, commitPlan, worktreePath } from '../items/git'
import { COMMON_DIR, replyFor, ROOT, type Reply } from './fixtures'

const BRANCH = 'feat/x/1-a'
const WORKTREES = '/work/app-worktrees'
const FOLDER = `${WORKTREES}/feat+x+1-a`
const TREE = '/w/t'
const PATH = 'docs/plans/p/plan.md'
const PLAN_DIR = `${TREE}/docs/plans/p`
const LIST = 'git worktree list --porcelain -z'
const SHOW = `git show-ref --verify --quiet refs/heads/${BRANCH}`
const ADD_NEW = `git worktree add --no-track -b ${BRANCH} -- ${FOLDER} master`
const ADD_OLD = `git worktree add -- ${FOLDER} ${BRANCH}`
const STATUS = `git status --porcelain -- ${PATH}`
const STAGING: Record<string, Reply> = { 'git add': {}, 'git commit': {}, [STATUS]: { stdout: `A  ${PATH}\n` } }

/** What `git worktree list --porcelain -z` prints for these entries: each field ends with a NUL, each entry with another. */
function listing(...entries: string[][]): string {
  return entries.map(fields => `${fields.join('\0')}\0\0`).join('')
}

/** One entry of that listing. */
function entry(path: string, branch: string, ...marks: string[]): string[] {
  return [`worktree ${path}`, 'HEAD abc', `branch refs/heads/${branch}`, ...marks]
}

const MAIN = entry(ROOT, 'master')
const OWN: Record<string, Reply> = { [COMMON_DIR]: { stdout: `${ROOT}/.git\n` }, 'git symbolic-ref HEAD': { stdout: `refs/heads/${BRANCH}\n` } }

/** A name listed in a folder, as `$.fs.list` shows it. */
type Listed = { name: string; isLink: boolean }

/** What a stub engine's file system holds: the folders that exist (by real path), the links (path to real path), and the names `list` shows in a folder. */
type Disk = { dirs: string[]; links: Record<string, string>; names: Record<string, Listed[]> }

/** A stub engine, the commands it was asked to run, its file operations, the files it holds, and the disk a test may change as the engine runs. */
type Stub = { $: EngineInterface; calls: string[]; ops: string[]; files: Map<string, string>; timeouts: Map<string, number | undefined>; disk: Disk; hooks: { afterWrite?: () => void; statFails?: string } }

/** The part of the engine the module uses: commands answered by their leading words (one with no reply fails), and a small file system over `disk`. */
function stub(replies: Record<string, Reply>, disk: Partial<Disk> = {}, commandsIn: Record<string, Record<string, Reply>> = {}): Stub {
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
    const reply = replyFor(commandsIn[init?.cwd ?? ''] ?? {}, argv) ?? replyFor(replies, argv) ?? { exitCode: 127 }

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
function withFolder(replies: Record<string, Reply>, names: string[] = [], links: Record<string, string> = {}) {
  return stub(replies, { dirs: ['/work', WORKTREES, '/elsewhere/folder'], links, names: { [WORKTREES]: names.map(name => ({ name, isLink: false })) } })
}

const NEW_BRANCH: Record<string, Reply> = { [LIST]: { stdout: listing(MAIN) }, [SHOW]: { exitCode: 1 }, [ADD_NEW]: {} }

test('a new branch gets a worktree beside the project, made from the base with no upstream', async () => {
  const { $, calls } = stub(NEW_BRANCH)

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: FOLDER, isNew: true })
  expect(calls).toContain(ADD_NEW)
  expect(worktreePath(ROOT, BRANCH)).toBe(FOLDER)
})

test('a branch that exists is checked out, not recreated', async () => {
  const { $, calls } = stub({ [LIST]: { stdout: listing(MAIN) }, [SHOW]: {}, [ADD_OLD]: {} })

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: FOLDER, isNew: true })
  expect(calls).toContain(ADD_OLD)
  expect(calls.some(line => line.includes('-b'))).toBe(false)
})

test('a branch that already has a worktree gives that one and adds nothing', async () => {
  const { $, calls } = stub({ ...OWN, [LIST]: { stdout: listing(MAIN, entry('/elsewhere/tree', BRANCH)) } })

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: '/elsewhere/tree', isNew: false })
  expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
})

test('a listed worktree that is a link to another repository, or to the main checkout, is refused naming its path', async () => {
  const listed = { [LIST]: { stdout: listing(MAIN, entry('/elsewhere/tree', BRANCH)) } }
  const other = stub({ ...OWN, ...listed }, {}, { '/elsewhere/tree': { [COMMON_DIR]: { stdout: '/other/app/.git\n' } } })
  const main = stub({ ...OWN, ...listed }, {}, { '/elsewhere/tree': { 'git symbolic-ref HEAD': { stdout: 'refs/heads/master\n' } } })

  for (const { $, calls } of [other, main]) {
    const result = await addWorktree($, ROOT, BRANCH, 'master')

    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('/elsewhere/tree')
    expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
  }
})

test('a path with line breaks cannot fake the entry of a branch, because the listing is read by its NULs', async () => {
  const faked = entry(`${ROOT}\nHEAD abc\nbranch refs/heads/${BRANCH}`, 'master')
  const { $, calls } = stub({ ...NEW_BRANCH, [LIST]: { stdout: listing(faked) } })

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: FOLDER, isNew: true })
  expect(calls).toContain(ADD_NEW)
})

test('a branch checked out in the main worktree is refused, naming it and saying to switch it', async () => {
  const { $, calls } = stub({ [LIST]: { stdout: listing(entry(ROOT, BRANCH)) } })
  const result = await addWorktree($, ROOT, BRANCH, 'master')

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toContain(ROOT)
  expect(JSON.stringify(result)).toContain('switch that checkout to another branch')
  expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
})

test('a branch name git would read as an option, or a path, is refused before git runs', async () => {
  const { $, calls } = stub({ [LIST]: { stdout: listing(MAIN) } })

  for (const bad of ['--force', '-b', 'a..b', 'a b', '../x', '']) {
    expect(await addWorktree($, ROOT, bad, 'master')).toMatchObject({ ok: false })
  }

  expect(await addWorktree($, ROOT, BRANCH, '--detach')).toMatchObject({ ok: false })
  expect(calls).toEqual([])
})

test('a worktree whose folder is gone is refused, whether git marks it prunable or only the folder is missing', async () => {
  const gone = '/gone/tree'

  for (const marks of [['prunable gitdir file points to non-existent location'], []]) {
    const { $, calls } = stub({ [LIST]: { stdout: listing(MAIN, entry(gone, BRANCH, ...marks)) } })
    const result = await addWorktree($, ROOT, BRANCH, 'master')

    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain(gone)
    expect(JSON.stringify(result)).toContain(BRANCH)
    expect(JSON.stringify(result)).toContain('git worktree prune')
    expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
  }
})

test('a locked worktree whose folder is gone is refused with the unlock hint', async () => {
  const { $ } = stub({ [LIST]: { stdout: listing(MAIN, entry('/gone/tree', BRANCH, 'locked')) } })
  const result = await addWorktree($, ROOT, BRANCH, 'master')

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toContain('git worktree unlock')
  expect(JSON.stringify(result)).toContain('bring the folder back')
})

test('a target path that exists, as a link too, is refused and nothing is added', async () => {
  const taken = withFolder(NEW_BRANCH, ['feat+x+1-a'])
  const linked = withFolder(NEW_BRANCH, ['feat+x+1-a'], {})

  linked.disk.names[WORKTREES] = [{ name: 'feat+x+1-a', isLink: true }]

  for (const { $, calls } of [taken, linked]) {
    const result = await addWorktree($, ROOT, BRANCH, 'master')

    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('already exists')
    expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
  }
})

test('a worktree folder that is a link out of its place beside the project is refused', async () => {
  const { $, calls } = withFolder(NEW_BRANCH, [], { [WORKTREES]: '/elsewhere/folder' })
  const result = await addWorktree($, ROOT, BRANCH, 'master')

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toContain('/elsewhere/folder')
  expect(calls.some(line => line.startsWith('git worktree add'))).toBe(false)
})

test('a worktree folder that is its own beside the project, with other names in it, is used', async () => {
  const { $, calls } = withFolder(NEW_BRANCH, ['other'])

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: FOLDER, isNew: true })
  expect(calls).toContain(ADD_NEW)
})

test('a failing worktree add ends its reason with what git said', async () => {
  const { $ } = stub({ ...NEW_BRANCH, [ADD_NEW]: { exitCode: 128, stderr: 'fatal: invalid reference: master\nmore' } })

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: false, reason: expect.stringMatching(/fatal: invalid reference: master$/) })
})

test('a git command stopped at its timeout gives that as the reason, not that it could not start', async () => {
  const run = async () => {
    throw new Error('timed out after 20000 ms')
  }
  const $ = { process: { run }, fs: {} } as unknown as EngineInterface

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toEqual({ ok: false, reason: expect.stringMatching(/timed out after 20000 ms$/) })
})

test('a plan is written and only that path is committed, whatever else is staged', async () => {
  const { $, calls, files } = stub(STAGING)

  expect(await commitPlan($, TREE, 'p', '# P\n')).toEqual({ ok: true, isCommitted: true })
  expect(files.get(`${TREE}/${PATH}`)).toBe('# P\n')
  expect(calls).toContain(`git add -- ${PATH}`)
  expect(calls.filter(line => line.startsWith('git commit'))).toEqual([`git commit --only -m docs(plan): add the plan p -- ${PATH}`])
  expect(calls.some(line => line.includes('git add -A') || line.includes('git add .'))).toBe(false)
})

test('a plan that is already committed as it is makes no commit', async () => {
  const { $, calls } = stub({ ...STAGING, [STATUS]: { stdout: '' } })

  expect(await commitPlan($, TREE, 'p', '# P\n')).toEqual({ ok: true, isCommitted: false })
  expect(calls.some(line => line.startsWith('git commit'))).toBe(false)
})

test('a slug that is not one folder name is refused and nothing is written', async () => {
  const { $, calls, files } = stub({})

  for (const bad of ['../x', 'a/b', '-x', '', '..']) {
    expect(await commitPlan($, TREE, bad, 'x')).toMatchObject({ ok: false })
  }

  expect(calls).toEqual([])
  expect([...files.keys()]).toEqual([])
})

test('a failing commit ends its reason with what git said', async () => {
  const { $ } = stub({ ...STAGING, 'git commit': { exitCode: 1, stderr: 'Author identity unknown\nmore' } })

  expect(await commitPlan($, TREE, 'p', '# P\n')).toEqual({ ok: false, reason: expect.stringMatching(/Author identity unknown$/) })
})

test('worktree add and commit run with the longer timeout, the other commands with the short one', async () => {
  const added = stub(NEW_BRANCH)
  const committed = stub(STAGING)

  await addWorktree(added.$, ROOT, BRANCH, 'master')
  await commitPlan(committed.$, TREE, 'p', '# P\n')

  expect(added.timeouts.get(ADD_NEW)).toBe(120_000)
  expect(added.timeouts.get(LIST)).toBe(20_000)
  expect(committed.timeouts.get(`git commit --only -m docs(plan): add the plan p -- ${PATH}`)).toBe(120_000)
  expect(committed.timeouts.get(`git add -- ${PATH}`)).toBe(20_000)
})

test('a plan whose folder is a link out of the worktree is refused before anything is written', async () => {
  for (const folder of ['docs', 'docs/plans', 'docs/plans/p']) {
    const { $, calls, ops } = stub(STAGING, { dirs: [`${TREE}/docs`, `${TREE}/docs/plans`, PLAN_DIR, '/elsewhere/x'], links: { [`${TREE}/${folder}`]: '/elsewhere/x' } })
    const result = await commitPlan($, TREE, 'p', '# P\n')

    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).toContain('/elsewhere/x')
    expect(ops).toEqual([])
    expect(calls).toEqual([])
  }
})

test('a plan.md that is a link is refused before anything is written', async () => {
  const { $, calls, ops } = stub(STAGING, { dirs: [`${TREE}/docs`, `${TREE}/docs/plans`, PLAN_DIR], names: { [PLAN_DIR]: [{ name: 'plan.md', isLink: true }] } })
  const result = await commitPlan($, TREE, 'p', '# P\n')

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toContain('is a link')
  expect(ops).toEqual([])
  expect(calls).toEqual([])
})

test('a leftover temporary file is removed first, and the plan is written in place of it', async () => {
  const { $, files, ops } = stub(STAGING)
  const temporary = `${TREE}/${PATH}.tmp`

  files.set(temporary, 'left over')

  expect(await commitPlan($, TREE, 'p', '# P\n')).toEqual({ ok: true, isCommitted: true })
  expect(files.get(`${TREE}/${PATH}`)).toBe('# P\n')
  expect(files.has(temporary)).toBe(false)
  expect(ops).toContain(`write ${temporary} ifVersion=0`)
})

test('a temporary file something else made first is not written over', async () => {
  const { $, ops, files } = stub(STAGING)
  const temporary = `${TREE}/${PATH}.tmp`
  const racing = $.fs.remove as (path: string) => Promise<void>

  $.fs.remove = (async (path: string) => {
    await racing(path).catch(() => undefined)
    files.set(path, 'theirs')
  }) as typeof $.fs.remove

  expect(await commitPlan($, TREE, 'p', '# P\n')).toMatchObject({ ok: false })
  expect(files.get(temporary)).toBe('theirs')
  expect(ops.some(op => op.startsWith('rename'))).toBe(false)
})

test('a folder swapped for a link while the plan was written stops the move and removes the temporary file', async () => {
  const { $, ops, disk, hooks } = stub(STAGING, { dirs: [`${TREE}/docs`, `${TREE}/docs/plans`, PLAN_DIR, '/elsewhere/x'] })

  hooks.afterWrite = () => {
    disk.links[`${TREE}/docs/plans`] = '/elsewhere/x'
  }

  const result = await commitPlan($, TREE, 'p', '# P\n')

  expect(result).toMatchObject({ ok: false })
  expect(ops.some(op => op.startsWith('rename'))).toBe(false)
  expect(ops).toContain(`remove ${TREE}/${PATH}.tmp`)
})

test('a recheck that fails after the temporary file was written removes it', async () => {
  const { $, files, ops, hooks } = stub(STAGING)

  hooks.afterWrite = () => {
    hooks.statFails = 'stat failed: EIO'
  }

  const result = await commitPlan($, TREE, 'p', '# P\n')

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toContain('EIO')
  expect(ops).toContain(`remove ${TREE}/${PATH}.tmp`)
  expect([...files.keys()]).toEqual([])
})

test('a write that fails half way removes the temporary file it left', async () => {
  const { $, files, hooks } = stub(STAGING)

  hooks.afterWrite = () => {
    throw new Error('write failed: ENOSPC')
  }

  expect(await commitPlan($, TREE, 'p', '# P\n')).toMatchObject({ ok: false })
  expect([...files.keys()]).toEqual([])
})
