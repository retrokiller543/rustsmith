import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { engine, git, gitFails, PLAN_PATH, removeFolders, REPO_ROOT, repository, worktreeOf } from './real-git-kit'

const { addWorktree, commitPlan, commitPlanFile, mainWorktreeOf } = await import('../hooks/work/items/git')
const { mergedTexts } = await import('../hooks/work/items/merged')
const { parseStacks } = await import('../hooks/work/items/stacks')
const { parsePlan } = await import('../hooks/work/plan')
const { fingerprint, readRecords } = await import('../hooks/work/records')
const { reviewedTree } = await import('../hooks/work/gate/tree')
const { defaultBranchOf, hasBaseOf, ORIGIN_REFS } = await import('../hooks/work/ship/facts')

afterEach(removeFolders)

/**
 * Checks the work tool's git steps against real repositories, which `claude plugin test` cannot do: it has no
 * node imports, no `$.process` and no `$.fs` beneath a test. Run it from the repository root with
 * `bun test --no-install ./plugins/workflow/checks/real-git.ts`. It lives outside `hooks/`, so the plugin's
 * own runner does not pick it up; the freeze has its own file, `real-freeze.ts`.
 */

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

const APPROVED = { slug: 'p', approved: { digest: 'd', at: 'then' }, stacks: [{ name: 'Stack 1', base: 'master', branches: [] }] } as unknown as Parameters<typeof mergedTexts>[2]

test('what is merged is the plan on origin/<base>: a remote branch or path that is missing is nothing, git failing otherwise is an error', async () => {
  const { root, repo } = repository()

  expect(await mergedTexts(engine(), repo, APPROVED)).toEqual([])

  git(root, 'clone', '-q', '--bare', repo, `${root}/origin.git`)
  git(repo, 'remote', 'add', 'origin', `${root}/origin.git`)
  git(repo, 'fetch', '-q')
  expect(await mergedTexts(engine(), repo, APPROVED)).toEqual([])

  fs.mkdirSync(path.join(repo, 'docs/plans/p'), { recursive: true })
  fs.writeFileSync(path.join(repo, PLAN_PATH), '- [x] **T1 — A** — done when: x\n')
  git(repo, 'add', PLAN_PATH)
  git(repo, 'commit', '-q', '-m', 'plan')
  expect(await mergedTexts(engine(), repo, APPROVED)).toEqual([])

  git(repo, 'push', '-q', 'origin', 'master')
  expect(await mergedTexts(engine(), repo, APPROVED)).toEqual(['- [x] **T1 — A** — done when: x\n'])
  expect(await mergedTexts(engine(), repo, { ...APPROVED, approved: null })).toEqual([])
  await expect(mergedTexts(engine(), root, APPROVED)).rejects.toThrow('git could not look for')
})

test('the plan on origin\'s default branch is merged when the remote-tracking ref of the stack base is gone, and an unknown default branch leaves only the bases', async () => {
  const { root, repo } = repository()
  const stacked = { ...APPROVED, stacks: [{ name: 'S1', base: 'feat/model', branches: [] }] } as unknown as Parameters<typeof mergedTexts>[2]

  git(root, 'clone', '-q', '--bare', repo, `${root}/origin.git`)
  git(repo, 'remote', 'add', 'origin', `${root}/origin.git`)
  git(repo, 'checkout', '-q', '-b', 'feat/model')
  git(repo, 'push', '-q', 'origin', 'feat/model')
  fs.mkdirSync(path.join(repo, 'docs/plans/p'), { recursive: true })
  fs.writeFileSync(path.join(repo, PLAN_PATH), '- [x] **T1 — A** — done when: x\n')
  git(repo, 'add', PLAN_PATH)
  git(repo, 'commit', '-q', '-m', 'plan')
  git(repo, 'push', '-q', 'origin', 'HEAD:master')
  git(repo, 'fetch', '-q')
  git(repo, 'remote', 'set-head', 'origin', 'master')
  git(repo, 'push', '-q', 'origin', '--delete', 'feat/model')
  git(repo, 'fetch', '-q', '--prune', 'origin')

  expect(gitFails(repo, 'rev-parse', '--verify', `${ORIGIN_REFS}feat/model`)).toBe(true)
  expect(await mergedTexts(engine(), repo, stacked)).toEqual(['- [x] **T1 — A** — done when: x\n'])

  git(repo, 'remote', 'set-head', 'origin', '--delete')

  expect(await mergedTexts(engine(), repo, stacked)).toEqual([])
})

test('a push of a branch of the plan that a later stack is based on merges nothing', async () => {
  const { root, repo } = repository()
  const stacked = { ...APPROVED, stacks: [{ name: 'S1', base: 'master', branches: [{ name: 'feat/a', tasks: ['T1'], worktree: null, pull: null }] }, { name: 'S2', base: 'feat/a', branches: [] }] } as unknown as Parameters<typeof mergedTexts>[2]

  git(root, 'clone', '-q', '--bare', repo, `${root}/origin.git`)
  git(repo, 'remote', 'add', 'origin', `${root}/origin.git`)
  git(repo, 'checkout', '-q', '-b', 'feat/a')
  fs.mkdirSync(path.join(repo, 'docs/plans/p'), { recursive: true })
  fs.writeFileSync(path.join(repo, PLAN_PATH), '- [x] **T1 — A** — done when: x\n')
  git(repo, 'add', PLAN_PATH)
  git(repo, 'commit', '-q', '-m', 'plan')
  git(repo, 'push', '-q', 'origin', 'feat/a')
  git(repo, 'fetch', '-q')

  expect(git(repo, 'rev-parse', '--verify', `refs/remotes/origin/feat/a:${PLAN_PATH}`)).not.toBe('')
  expect(await mergedTexts(engine(), repo, stacked)).toEqual([])
})

test('the plan is committed as the file stands, and a second commit of it makes none', async () => {
  const { repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')

  fs.mkdirSync(path.join(tree, 'docs/plans/p'), { recursive: true })
  fs.writeFileSync(path.join(tree, PLAN_PATH), '- [x] **T1 — A** — done when: x\n')

  expect(await commitPlanFile(engine(), tree, 'p')).toEqual({ ok: true, isCommitted: true })
  expect(await commitPlanFile(engine(), tree, 'p')).toEqual({ ok: true, isCommitted: false })
  expect(git(tree, 'show', `HEAD:${PLAN_PATH}`)).toBe('- [x] **T1 — A** — done when: x')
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

test('a pass stays current while an untracked file keeps the reviewed content, and an edit makes it stale', async () => {
  const { repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const names = ['new file.txt', 'odd "name".txt', 'line\nbreak.txt']
  const head = () => git(tree, 'rev-parse', 'HEAD')
  const freshness = async () => (await readRecords(engine(), tree, 'feat/a', head())).gate?.freshness

  for (const name of names) fs.writeFileSync(path.join(tree, name), 'one\n')

  const stamped = { version: 1, state: 'pass', kind: 'code', head: head(), fingerprint: await fingerprint(engine(), tree), tree: await reviewedTree(engine(), tree), at: 'then', issue: null, rows: [] }
  const records = `${tree}/.tasks/feat+a`

  fs.mkdirSync(records, { recursive: true })
  fs.writeFileSync(`${records}/gate.json`, JSON.stringify(stamped))
  expect(await freshness()).toBe('current')

  fs.writeFileSync(path.join(tree, names[1] ?? ''), 'two\n')
  expect(await freshness()).toBe('stale')

  fs.writeFileSync(path.join(tree, names[1] ?? ''), 'one\n')
  expect(await freshness()).toBe('current')

  fs.writeFileSync(path.join(tree, 'added.txt'), 'x\n')
  expect(await freshness()).toBe('stale')
  fs.rmSync(path.join(tree, 'added.txt'))

  git(tree, 'add', '-A', '--', ...names.slice(0, 2))
  git(tree, 'add', '-A', '--', names[2] ?? '')
  git(tree, 'commit', '-q', '-m', 'as reviewed')
  expect((await readRecords(engine(), tree, 'feat/a', head())).gate?.freshness).toBe('current')
})
