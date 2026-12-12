import { afterEach, expect, mock, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import type { EngineInterface } from 'claude-code'

mock.module('claude-code', () => ({ atom: (value: unknown) => ({ value }), read: () => undefined, update: () => undefined }))

const { addWorktree, commitPlan, mainWorktreeOf } = await import('../hooks/work/items/git')
const { frozenRefusal } = await import('../hooks/work/items/guard')
const { itemsKey } = await import('../hooks/work/items/registry')
const { reviewsKey } = await import('../hooks/work/items/review')
const { parseStacks } = await import('../hooks/work/items/stacks')
const { parsePlan } = await import('../hooks/work/plan')
const { defaultBranchOf, hasBaseOf, ORIGIN_REFS } = await import('../hooks/work/ship/facts')
const { board } = await import('../hooks/work/state')

/**
 * Checks the work tool's git steps against real repositories, which `claude plugin test` cannot do: it has no
 * node imports, no `$.process` and no `$.fs` beneath a test. Run it from the repository root with
 * `bun test --no-install ./plugins/workflow/checks/real-git.ts`. It lives outside `hooks/`, so the plugin's
 * own runner does not pick it up.
 */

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
const PLAN_PATH = 'docs/plans/p/plan.md'
const REPO_ROOT = path.resolve(import.meta.dir, '../../..')
const folders: string[] = []

/** A directory entry as `$.fs.list` answers it. */
type Entry = { name: string; kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean }

/** What a path is, without following a link at it; null when nothing is there. */
function lookAt(target: string): fs.Stats | null {
  try {
    return fs.lstatSync(target)
  } catch {
    return null
  }
}

/** The part of the engine that `items/git.ts` and `items/guard.ts` use, on node, with the engine's semantics as its type declarations give them: the mod's store holds `stored`, and an old git is one before 2.36, which does not know `-z` for a listing of worktrees. */
function engine({ stored = {}, isOld = false }: { stored?: Record<string, unknown>; isOld?: boolean } = {}): EngineInterface {
  const run = async (argv: readonly string[], init?: { cwd?: string; env?: Record<string, string> }) => {
    if (isOld && argv[1] === 'worktree' && argv.includes('-z')) return { exitCode: 129, stdout: '', stderr: "error: unknown switch `z'", isStdoutTruncated: false, isStderrTruncated: false }

    const result = spawnSync(argv[0] ?? '', argv.slice(1), { cwd: init?.cwd, encoding: 'utf8', env: { ...ENV, ...init?.env } })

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
function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV })

  if (result.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd} failed: ${result.stderr}`)

  return result.stdout.trim()
}

/** Whether git fails for these arguments in a directory. */
function gitFails(cwd: string, ...args: string[]): boolean {
  return spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV }).status !== 0
}

/** A fresh repository with one commit on master, inside a fresh temporary folder that is removed after the test, whether it failed or not. */
function repository(name = 'app'): { root: string; repo: string } {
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

/** The worktree `addWorktree` made, or a failure of the test naming why not. */
async function worktreeOf(repo: string, branch: string, base = 'master'): Promise<string> {
  const result = await addWorktree(engine(), repo, branch, base)

  if (!result.ok) throw new Error(result.reason)

  return result.worktree
}

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
})

test('a new branch is made from its base at the right path with no upstream, and a second call reuses it', async () => {
  const { root, repo } = repository()
  const first = await addWorktree(engine(), repo, 'feat/a', 'master')

  expect(first).toEqual({ ok: true, worktree: `${root}/app-worktrees/feat+a`, isNew: true })
  expect(git(repo, 'rev-parse', 'feat/a')).toBe(git(repo, 'rev-parse', 'master'))
  expect(git(`${root}/app-worktrees/feat+a`, 'symbolic-ref', 'HEAD')).toBe('refs/heads/feat/a')
  expect(gitFails(repo, 'config', '--get', 'branch.feat/a.remote')).toBe(true)
  expect(gitFails(repo, 'config', '--get', 'branch.feat/a.merge')).toBe(true)
  expect(await addWorktree(engine(), repo, 'feat/a', 'master')).toEqual({ ok: true, worktree: `${root}/app-worktrees/feat+a`, isNew: false })
  expect(git(repo, 'worktree', 'list', '--porcelain').split('\n').filter(line => line === 'branch refs/heads/feat/a')).toHaveLength(1)
})

test('a later branch starts from the one below it', async () => {
  const { repo } = repository()
  const below = await worktreeOf(repo, 'feat/a')

  expect((await commitPlan(engine(), below, 'p', '# P\n')).ok).toBe(true)

  await worktreeOf(repo, 'feat/b', 'feat/a')

  expect(git(repo, 'rev-parse', 'feat/b')).toBe(git(repo, 'rev-parse', 'feat/a'))
  expect(git(repo, 'rev-parse', 'feat/b')).not.toBe(git(repo, 'rev-parse', 'master'))
})

test('beside a local branch named origin/trunk, the default branch and a new branch still come from origin, with no upstream', async () => {
  const { root, repo } = repository()
  const first = git(repo, 'rev-parse', 'HEAD')

  git(repo, 'branch', 'trunk')
  git(root, 'clone', '-q', '--bare', repo, `${root}/origin.git`)
  git(repo, 'remote', 'add', 'origin', `${root}/origin.git`)
  git(repo, 'fetch', '-q')
  git(repo, 'remote', 'set-head', 'origin', 'trunk')
  git(repo, 'config', 'branch.autoSetupMerge', 'always')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'second')
  git(repo, 'branch', '--no-track', 'origin/trunk')

  expect(git(repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')).not.toBe('origin/trunk')
  expect(await defaultBranchOf(engine(), repo)).toBe('trunk')
  expect(await hasBaseOf(engine(), repo, 'trunk')).toBe(true)
  expect(await hasBaseOf(engine(), repo, 'nope')).toBe(false)

  const tree = await worktreeOf(repo, 'feat/a', `${ORIGIN_REFS}trunk`)

  expect(git(tree, 'rev-parse', 'HEAD')).toBe(first)
  expect(git(tree, 'symbolic-ref', 'HEAD')).toBe('refs/heads/feat/a')
  expect(gitFails(repo, 'config', '--get', 'branch.feat/a.merge')).toBe(true)

  const upper = await worktreeOf(repo, 'feat/b', 'refs/heads/feat/a')

  expect(git(upper, 'rev-parse', 'HEAD')).toBe(first)
  expect(git(upper, 'symbolic-ref', 'HEAD')).toBe('refs/heads/feat/b')
  expect(gitFails(repo, 'config', '--get', 'branch.feat/b.merge')).toBe(true)
})

test('the main worktree is named from any folder of a repository, by an old git too; a bare repository is named as one, and outside there is none', async () => {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')

  fs.mkdirSync(`${tree}/docs`)
  git(root, 'clone', '-q', '--bare', repo, `${root}/lib.git`)
  git(`${root}/lib.git`, 'worktree', 'add', '-q', `${root}/lib`, 'master')

  for (const isOld of [false, true]) {
    expect(await mainWorktreeOf(engine({ isOld }), `${tree}/docs`)).toMatchObject({ path: repo, isBare: false })
    expect(await mainWorktreeOf(engine({ isOld }), `${root}/lib`)).toMatchObject({ path: `${root}/lib.git`, isBare: true })
    expect(await mainWorktreeOf(engine({ isOld }), root)).toBeNull()
  }
})

test('an old git finds a worktree that is locked, and refuses to list one whose path has a line break', async () => {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')

  git(repo, 'worktree', 'lock', '--reason', 'on a\nstick', tree)
  git(repo, 'worktree', 'add', '-q', '--detach', `${root}/detached`)
  expect(await addWorktree(engine({ isOld: true }), repo, 'feat/a', 'master')).toEqual({ ok: true, worktree: tree, isNew: false })
  git(repo, 'worktree', 'add', '-q', '-b', 'other', `${root}/x\nbranch refs/heads/feat/b`)
  expect(await addWorktree(engine({ isOld: true }), repo, 'feat/b', 'master')).toMatchObject({ ok: false, reason: expect.stringContaining('line break') })
  expect(await addWorktree(engine(), repo, 'feat/b', 'master')).toMatchObject({ ok: true, isNew: true })
})

test('an approved plan stays frozen when files beside it or above it make a repository of their own, and is not frozen beside a bare one', async () => {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const draft = `${repo}/.tasks/drafts/p/plan.md`
  const text = '# P\n\n**Branch:** feat/a\n\n## Tasks\n\n- [ ] **T1 — One** — done when: x\n'
  const item = { kind: 'plan', session: 's', slug: 'p', draft, issues: [], stacks: [], approved: { digest: 'd', at: 'then' }, handedOffAt: null }
  const review = { slug: 'p', digest: 'd', text, stacks: [], answer: null, isWithdrawn: false }
  const $ = engine({ stored: { [itemsKey(repo)]: { version: 1, items: [item] }, [reviewsKey(repo)]: { version: 1, reviews: [review] } } })
  const write = (file: string, content: string) => frozenRefusal($, { tool: 'Write', file_path: file, content })

  git(root, 'clone', '-q', '--bare', repo, `${root}/lib.git`)
  git(`${root}/lib.git`, 'worktree', 'add', '-q', `${root}/lib`, 'master')
  board.checkouts = [{ repo: `${root}/lib` }] as typeof board.checkouts

  for (const [file, above] of [[`${tree}/${PLAN_PATH}`, `${tree}/docs`], [draft, `${repo}/.tasks`]] as const) {
    const folder = path.dirname(file)

    fs.mkdirSync(folder, { recursive: true })

    for (const isBare of [null, false, true]) {
      if (isBare !== null) {
        for (const name of ['objects', 'refs']) fs.mkdirSync(`${folder}/${name}`, { recursive: true })

        fs.writeFileSync(`${folder}/HEAD`, 'ref: refs/heads/master\n')
        fs.writeFileSync(`${folder}/config`, `[core]\n\tbare = ${isBare}\n`)
        expect(git(folder, 'rev-parse', '--absolute-git-dir')).toBe(folder)
      }

      expect((await write(file, `${text}more\n`))?.deny).toContain('it is frozen')
      expect(await write(file, text.replace('[ ]', '[x]'))).toBeNull()
    }

    fs.rmSync(folder, { recursive: true })
    git(above, 'init', '-q')
    expect((await write(file, `${text}more\n`))?.deny).toContain('it is frozen')
  }

  expect(await write(`${root}/lib/${PLAN_PATH}`, 'x')).toBeNull()
})

test('commitPlan commits only the plan while another staged file stays staged, and a second call commits nothing', async () => {
  const { repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')

  fs.writeFileSync(`${tree}/other`, 'staged\n')
  git(tree, 'add', 'other')

  expect(await commitPlan(engine(), tree, 'p', '# P\n')).toEqual({ ok: true, isCommitted: true })
  expect(git(tree, 'show', '--name-only', '--format=', 'HEAD')).toBe(PLAN_PATH)
  expect(git(tree, 'diff', '--cached', '--name-only')).toBe('other')
  expect(fs.readFileSync(`${tree}/${PLAN_PATH}`, 'utf8')).toBe('# P\n')

  const head = git(tree, 'rev-parse', 'HEAD')

  expect(await commitPlan(engine(), tree, 'p', '# P\n')).toEqual({ ok: true, isCommitted: false })
  expect(git(tree, 'rev-parse', 'HEAD')).toBe(head)
  expect(git(tree, 'diff', '--cached', '--name-only')).toBe('other')
})

test('a failing pre-commit hook gives its message and leaves HEAD, and the same call works once the hook is gone', async () => {
  const { repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const hook = `${repo}/.git/hooks/pre-commit`
  const head = git(tree, 'rev-parse', 'HEAD')

  fs.writeFileSync(hook, '#!/bin/sh\necho hook says no >&2\nexit 1\n', { mode: 0o755 })

  const refused = await commitPlan(engine(), tree, 'p', '# P\n')

  expect(refused.ok).toBe(false)
  expect(JSON.stringify(refused)).toContain('hook says no')
  expect(git(tree, 'rev-parse', 'HEAD')).toBe(head)

  fs.rmSync(hook)

  expect(await commitPlan(engine(), tree, 'p', '# P\n')).toEqual({ ok: true, isCommitted: true })
  expect(git(tree, 'rev-parse', 'HEAD')).not.toBe(head)
})

test('a worktree git cannot add is refused with git\'s reason, not its progress', async () => {
  const { repo } = repository()

  git(repo, 'branch', 'feat')

  expect(await addWorktree(engine(), repo, 'feat/a', 'master')).toMatchObject({ ok: false, reason: expect.stringContaining('fatal: ') })
})

test('a branch checked out in the main worktree is refused', async () => {
  const { repo } = repository()
  const result = await addWorktree(engine(), repo, 'master', 'master')

  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).toContain(repo)
  expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain('app-worktrees')
})

test('a worktree whose folder is gone is refused, and so is the same one locked, and neither is pruned', async () => {
  const { repo } = repository()
  const gone = await worktreeOf(repo, 'feat/gone')
  const locked = await worktreeOf(repo, 'feat/locked')

  git(repo, 'worktree', 'lock', locked)
  fs.rmSync(gone, { recursive: true })
  fs.rmSync(locked, { recursive: true })

  const first = await addWorktree(engine(), repo, 'feat/gone', 'master')
  const second = await addWorktree(engine(), repo, 'feat/locked', 'master')

  expect(first.ok).toBe(false)
  expect(JSON.stringify(first)).toContain('git worktree prune')
  expect(second.ok).toBe(false)
  expect(JSON.stringify(second)).toContain('git worktree unlock')
  expect(git(repo, 'worktree', 'list', '--porcelain')).toContain(gone)
  expect(git(repo, 'worktree', 'list', '--porcelain')).toContain(locked)
})

test('a link to another repository in the place of a worktree is refused, and that repository is left alone', async () => {
  const { repo } = repository()
  const { repo: other } = repository('other')
  const tree = await worktreeOf(repo, 'feat/a')
  const head = git(other, 'rev-parse', 'HEAD')

  fs.renameSync(tree, `${tree}.moved`)
  fs.symlinkSync(other, tree)

  const result = await addWorktree(engine(), repo, 'feat/a', 'master')

  expect(git(repo, 'worktree', 'list', '--porcelain')).toContain(tree)
  expect(result.ok).toBe(false)
  expect(JSON.stringify(result)).toContain(tree)
  expect(git(other, 'rev-parse', 'HEAD')).toBe(head)
  expect(fs.existsSync(`${other}/docs`)).toBe(false)
})

test('a docs/plans linked out of the worktree is refused and nothing is written there', async () => {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const outside = path.join(root, 'outside')

  fs.mkdirSync(outside)
  fs.mkdirSync(`${tree}/docs`)
  fs.symlinkSync(outside, `${tree}/docs/plans`)

  const result = await commitPlan(engine(), tree, 'p', '# P\n')

  expect(result.ok).toBe(false)
  expect(fs.readdirSync(outside)).toEqual([])
  expect(git(tree, 'rev-list', '--count', 'HEAD')).toBe('1')
})

test('every plan of this repository with a ## Stacks section reads as stacks that place every top-level task', () => {
  const plans = path.join(REPO_ROOT, 'docs/plans')
  const texts = fs
    .readdirSync(plans)
    .map(slug => path.join(plans, slug, 'plan.md'))
    .filter(file => fs.existsSync(file))
    .map(file => ({ file, text: fs.readFileSync(file, 'utf8') }))
    .filter(({ text }) => /^## Stacks\s*$/m.test(text))

  expect(texts.length).toBeGreaterThan(0)

  for (const { file, text } of texts) {
    const stacks = parseStacks(text.replace(/^\*\*Branch:\*\*.*\n/m, ''), 'master')

    if (typeof stacks === 'string') throw new Error(`${file}: ${stacks}`)

    const placed = stacks.flatMap(stack => stack.branches.flatMap(branch => branch.tasks))
    const noBranch = (/^- \*\*No branch\*\*:\s*(.+)$/m.exec(text)?.[1] ?? '').split(',').map(id => id.trim())
    const whole = parsePlan('', text).tasks.filter(task => task.parent === null && /^T\d+$/.test(task.id))

    expect(whole.length).toBeGreaterThan(0)

    for (const task of whole) expect(placed.includes(task.id) || noBranch.includes(task.id)).toBe(true)
  }
})
