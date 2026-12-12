import { afterEach, expect, test } from 'bun:test'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { engine, git, gitFails, removeFolders, repository, worktreeOf } from './real-git-kit'

const { removableOf, removeBranch, removeDraft } = await import('../hooks/work/items/removal')

/** Two moments a second apart, the smallest step between the dates of commits. */
const FIRST = '2026-01-01T00:00:00Z'
const NEXT = '2026-01-01T00:00:01Z'
const UNMERGED = /^it has [12] local commit\(s\) that are in no merged pull request, such as [0-9a-f]{8}$/

afterEach(removeFolders)

/**
 * Checks what cleanup removes against real repositories: the worktree, the branch and the records of merged work,
 * and above all what stays. Run it from the repository root with
 * `bun test --no-install ./plugins/workflow/checks/real-removal.ts`.
 */

/** A bare repository as origin of this one, where the forge keeps the head of pull request 1 at this commit. */
function publish(root: string, repo: string, head: string): string {
  const origin = path.join(root, 'origin.git')

  git(root, 'init', '-q', '--bare', '-b', 'master', origin)
  git(repo, 'remote', 'add', 'origin', origin)
  git(repo, 'push', '-q', 'origin', 'master', `${head}:refs/pull/1/head`)

  return origin
}

/** A repository with `feat/a` in its own worktree, one commit ahead of master, as a merged pull request leaves it, and records of it in the base checkout. */
async function merged(isOld = false) {
  const { root, repo } = repository()
  const tree = await worktreeOf(repo, 'feat/a')
  const records = path.join(repo, '.tasks/feat+a')

  fs.writeFileSync(path.join(tree, 'a.txt'), 'a\n')
  git(tree, 'add', 'a.txt')
  git(tree, 'commit', '-q', '-m', 'work')
  git(repo, 'config', 'branch.feat/a.remote', 'origin')
  fs.mkdirSync(path.join(records, 'logs'), { recursive: true })
  fs.writeFileSync(path.join(records, 'logs/one'), 'x')

  const head = git(tree, 'rev-parse', 'HEAD')
  const branch = { name: 'feat/a', tasks: [], worktree: tree, pull: 1, merged: head, isByName: false }
  const $ = engine({ isOld })
  const judge = () => removableOf($, repo, branch, [branch])

  publish(root, repo, head)

  const remove = async () => {
    const found = await judge()

    if ('reason' in found) throw new Error(found.reason)

    await removeBranch($, repo, branch, found)
  }

  return { $, root, repo, tree, records, head, branch, judge, remove }
}

/** Whether a branch is still there. */
function hasBranch(repo: string, name = 'feat/a'): boolean {
  return !gitFails(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`)
}

for (const isOld of [false, true]) {
  test(`a merged branch goes with its worktree, its settings and its records, ${isOld ? 'by an old git too' : 'and nothing else does'}`, async () => {
    const { repo, tree, records, judge, remove } = await merged(isOld)

    git(repo, 'branch', 'other')
    fs.mkdirSync(path.join(repo, '.tasks/other'))
    await remove()

    expect(fs.existsSync(tree)).toBe(false)
    expect(hasBranch(repo)).toBe(false)
    expect(gitFails(repo, 'config', '--get', 'branch.feat/a.remote')).toBe(true)
    expect(fs.existsSync(records)).toBe(false)
    expect(hasBranch(repo, 'other')).toBe(true)
    expect(fs.existsSync(path.join(repo, '.tasks/other'))).toBe(true)
    expect(git(repo, 'worktree', 'list', '--porcelain').split('\n').filter(line => line.startsWith('worktree '))).toEqual([`worktree ${repo}`])
    expect(await judge()).toEqual({ worktree: null, head: null })
    await remove()
  })
}

test('a changed, staged or untracked file keeps the worktree, also when the person told git not to show untracked ones', async () => {
  const { repo, tree, judge } = await merged()

  git(repo, 'config', 'status.showUntrackedFiles', 'no')

  for (const prepare of [() => fs.writeFileSync(path.join(tree, 'a.txt'), 'b\n'), () => git(tree, 'add', 'a.txt')]) {
    prepare()
    expect(await judge()).toMatchObject({ reason: expect.stringContaining('1 uncommitted or untracked file(s), such as a.txt') })
  }

  git(tree, 'reset', '-q', '--hard')
  fs.writeFileSync(path.join(tree, 'notes.txt'), 'x\n')
  expect(await judge()).toMatchObject({ reason: expect.stringContaining('such as notes.txt') })
  expect(fs.existsSync(tree)).toBe(true)
})

test('a file written after the check keeps the worktree and the branch: git refuses without force', async () => {
  const { $, repo, tree, branch, judge } = await merged()
  const found = await judge()

  git(repo, 'config', 'status.showUntrackedFiles', 'no')
  fs.writeFileSync(path.join(tree, 'notes.txt'), 'x\n')

  if ('reason' in found) throw new Error(found.reason)

  await expect(removeBranch($, repo, branch, found)).rejects.toThrow('modified or untracked files')
  expect(fs.readFileSync(path.join(tree, 'notes.txt'), 'utf8')).toBe('x\n')
  expect(hasBranch(repo)).toBe(true)
})

test('a commit made before or after the check keeps the branch at that commit', async () => {
  const { $, repo, tree, branch, judge } = await merged()
  const found = await judge()

  git(tree, 'commit', '-q', '--allow-empty', '-m', 'later')

  const later = git(tree, 'rev-parse', 'HEAD')

  if ('reason' in found) throw new Error(found.reason)

  expect(await judge()).toMatchObject({ reason: expect.stringContaining(`1 local commit(s) that are in no merged pull request, such as ${later.slice(0, 8)}`) })
  await expect(removeBranch($, repo, branch, found)).rejects.toThrow('update-ref')
  expect(git(repo, 'rev-parse', 'refs/heads/feat/a')).toBe(later)
})

test('a worktree whose folder was deleted is cleared, unless it is locked', async () => {
  const { repo, tree, judge, remove } = await merged()

  fs.rmSync(tree, { recursive: true })
  git(repo, 'worktree', 'lock', tree)
  expect(await judge()).toMatchObject({ reason: expect.stringContaining('is locked') })

  git(repo, 'worktree', 'unlock', tree)
  await remove()
  expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain(tree)
  expect(hasBranch(repo)).toBe(false)
})

test('a worktree on another branch, or a branch checked out in the main worktree, stays', async () => {
  const { repo, tree, judge } = await merged()

  git(tree, 'checkout', '-q', '--detach')
  expect(await judge()).toMatchObject({ reason: expect.stringContaining('no branch checked out instead') })

  git(repo, 'checkout', '-q', 'feat/a')
  expect(await judge()).toMatchObject({ reason: expect.stringContaining('checked out in the main worktree') })
  expect(hasBranch(repo)).toBe(true)
})

test('a folder moved away with a link to another repository in its place is left alone', async () => {
  const { tree, judge } = await merged()
  const { repo: other } = repository('other')

  fs.renameSync(tree, `${tree}.moved`)
  fs.symlinkSync(other, tree)

  expect(await judge()).toMatchObject({ reason: expect.stringContaining('is not a worktree of') })
  expect(fs.existsSync(path.join(other, 'README'))).toBe(true)
})

test('links in the records are removed and not followed, and records or drafts reached through a link stay', async () => {
  const { $, root, repo, records, remove } = await merged()
  const outside = path.join(root, 'outside')

  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'keep'), 'x')
  fs.symlinkSync(outside, path.join(records, 'out'))
  await remove()
  expect(fs.existsSync(records)).toBe(false)
  expect(fs.readdirSync(outside)).toEqual(['keep'])

  fs.mkdirSync(path.join(repo, '.tasks/drafts'))
  fs.symlinkSync(outside, path.join(repo, '.tasks/drafts/p'))
  await expect(removeDraft($, repo, 'p')).rejects.toThrow('a link leads it elsewhere')
  expect(fs.readdirSync(outside)).toEqual(['keep'])
})

test('a branch named like a shared folder of .tasks takes none of the drafts with it', async () => {
  const { repo } = repository()
  const draft = path.join(repo, '.tasks/drafts/p/plan.md')
  const $ = engine()
  const branch = { name: 'drafts', tasks: [], worktree: null, pull: 1, merged: git(repo, 'rev-parse', 'HEAD'), isByName: false }

  git(repo, 'branch', 'drafts')
  fs.mkdirSync(path.dirname(draft), { recursive: true })
  fs.writeFileSync(draft, '# P\n')

  const found = await removableOf($, repo, branch, [branch])

  if ('reason' in found) throw new Error(found.reason)

  await removeBranch($, repo, branch, found)
  expect(hasBranch(repo, 'drafts')).toBe(false)
  expect(fs.existsSync(draft)).toBe(true)
})

/** Makes a worktree on a branch of its own in an ignored folder of another worktree, with a file in it that is in no commit; that file. */
function nest(repo: string, tree: string): string {
  const inner = path.join(tree, 'ignored/inner')

  fs.appendFileSync(path.join(repo, '.git/info/exclude'), 'ignored/\n')
  git(repo, 'worktree', 'add', '-q', '-b', 'inner', inner)
  fs.writeFileSync(path.join(inner, 'unsaved.txt'), 'x\n')

  return path.join(inner, 'unsaved.txt')
}

for (const isLocked of [false, true]) {
  test(`a worktree inside the one to remove keeps it, ${isLocked ? 'locked' : 'with an unsaved file'}, also when it was made after the check`, async () => {
    const { $, repo, tree, branch, judge } = await merged()
    const found = await judge()
    const unsaved = nest(repo, tree)
    const reason = `another worktree, ${path.dirname(unsaved)}, is inside its worktree ${tree}`

    if (isLocked) git(repo, 'worktree', 'lock', path.dirname(unsaved))

    if ('reason' in found) throw new Error(found.reason)

    expect(git(tree, 'status', '--porcelain')).toBe('')
    expect(await judge()).toMatchObject({ reason: expect.stringContaining(reason) })
    await expect(removeBranch($, repo, branch, found)).rejects.toThrow(reason)
    expect(fs.readFileSync(unsaved, 'utf8')).toBe('x\n')
    expect(hasBranch(repo)).toBe(true)
  })
}

/** Commits one file of a checkout with this text, authored at `date` when one is given; the commit. */
function commit(tree: string, file: string, text: string, date = ''): string {
  fs.writeFileSync(path.join(tree, file), text)
  git(tree, 'add', file)
  git(tree, 'commit', '-q', '-m', `change ${file}`, ...(date === '' ? [] : ['--date', date]))

  return git(tree, 'rev-parse', 'HEAD')
}

/** One branch of a stack below. */
type Layer = { name: string; tasks: string[]; worktree: string; pull: number; merged: string; isByName: boolean }

/**
 * A stack of three branches with two commits each that the forge merged from the bottom up: each one squashed onto
 * master, and the ones above it rebased onto that, in a clone of its own, so the local repository has neither the new
 * commits nor the local branches any change.
 */
async function mergedStack() {
  const { root, repo } = repository()
  const origin = publish(root, repo, git(repo, 'rev-parse', 'HEAD'))
  const forge = path.join(root, 'forge')
  const layers: Layer[] = []
  let below = 'master'

  for (const [at, letter] of ['a', 'b', 'c'].entries()) {
    const name = `feat/${letter}`
    const worktree = await worktreeOf(repo, name, below)

    commit(worktree, `${letter}.ts`, `if (${letter}) {\n  one()\n}\n`)
    commit(worktree, 'README', `x\n${['a', 'b', 'c'].slice(0, at + 1).join('\n')}\n`)
    git(repo, 'push', '-q', 'origin', name)
    layers.push({ name, tasks: [], worktree, pull: at + 1, merged: '', isByName: false })
    below = name
  }

  git(root, 'clone', '-q', origin, forge)

  for (const [at, layer] of layers.entries()) {
    const old = layers[at - 1]

    git(forge, 'checkout', '-q', layer.name)

    if (old !== undefined) git(forge, 'rebase', '-q', '--onto', 'master', `origin/${old.name}`)

    layer.merged = git(forge, 'rev-parse', 'HEAD')
    git(forge, 'push', '-q', origin, `+HEAD:refs/pull/${layer.pull}/head`)
    git(forge, 'checkout', '-q', 'master')
    git(forge, 'merge', '-q', '--squash', layer.name)
    git(forge, 'commit', '-q', '-m', `squash ${layer.name}`)
  }

  git(forge, 'push', '-q', origin, 'master')

  const $ = engine()
  const judge = (layer: Layer) => removableOf($, repo, layer, layers)
  const [a, b, c] = layers as [Layer, Layer, Layer]

  return { $, repo, origin, layers, a, b, c, judge }
}

test('a stack the forge rebased as it was merged goes whole, and nothing but the branches changes', async () => {
  const { $, repo, layers, b, c, judge } = await mergedStack()
  const refs = () => git(repo, 'for-each-ref').split('\n')
  const others = refs().filter(line => !/refs\/heads\/feat\//.test(line))

  git(repo, 'config', 'remote.origin.fetch', '+refs/*:refs/mirror/*')
  git(repo, 'config', 'fetch.prune', 'true')
  expect(gitFails(repo, 'cat-file', '-e', b.merged)).toBe(true)
  expect(gitFails(repo, 'cat-file', '-e', c.merged)).toBe(true)

  for (const layer of layers) {
    const head = git(repo, 'rev-parse', layer.name)
    const found = await judge(layer)

    expect(found).toEqual({ worktree: layer.worktree, head })

    if ('reason' in found) throw new Error(found.reason)

    await removeBranch($, repo, layer, found)
    expect(fs.existsSync(layer.worktree)).toBe(false)
    expect(hasBranch(repo, layer.name)).toBe(false)
  }

  expect(refs()).toEqual(others)
  expect(fs.existsSync(path.join(repo, '.git/FETCH_HEAD'))).toBe(false)
})

test('a rebased branch stays with one more commit, a merge commit, or a commit with other content', async () => {
  const { repo, c, judge } = await mergedStack()
  const head = git(repo, 'rev-parse', c.name)
  const changes: [string, () => unknown][] = [
    ['one more commit', () => commit(c.worktree, 'c.ts', 'late\n')],
    ['a merge commit', () => git(c.worktree, 'merge', '-q', '--no-ff', '-m', 'merge', git(repo, 'commit-tree', '-p', 'master', '-m', 'side', 'master^{tree}'))],
    ['other content', () => git(c.worktree, 'commit', '-q', '--amend', '-m', 'change README', '--only', '--', 'README')],
    ['other spaces', () => git(c.worktree, 'commit', '-q', '--amend', '-m', 'change README', '--only', '--', 'README')],
  ]
  const texts: Record<string, string> = { 'other content': 'x\na\nb\nother\n', 'other spaces': 'x\na\nb\n  c\n' }

  for (const [what, change] of changes) {
    const text = texts[what]

    if (text !== undefined) fs.writeFileSync(path.join(c.worktree, 'README'), text)

    change()
    expect(await judge(c)).toMatchObject({ reason: expect.stringMatching(UNMERGED) })
    git(c.worktree, 'reset', '-q', '--hard', head)
    expect(await judge(c)).toEqual({ worktree: c.worktree, head })
  }
})

test('a rebased branch stays when the merged pull requests cannot be fetched, or when one it needs is not among them', async () => {
  const { $, repo, origin, a, c, judge } = await mergedStack()

  expect(await removableOf($, repo, c, [c])).toMatchObject({ reason: expect.stringContaining('it has 4 local commit(s)') })
  git(origin, 'update-ref', '-d', 'refs/pull/2/head')
  expect(await judge(a)).toMatchObject({ head: a.merged })
  await expect(judge(c)).rejects.toThrow("git fetch: fatal: couldn't find remote ref refs/pull/2/head")
})

/** A workflow file with two jobs of the same steps, some with a timeout: adding one to either job is the same patch but for its place. */
function jobs(...timed: string[]): string {
  return ['one', 'two'].map(job => `${job}:\n  a\n  b\n  c\n${timed.includes(job) ? '  timeout: 5\n' : ''}  d\n  e\n  f\n`).join('')
}

/** Two merged branches the forge rebased: one gives job two its timeout, and the other, above it or beside it, adds a file. */
async function mergedJobs(isStacked: boolean) {
  const { root, repo } = repository()

  commit(repo, 'ci.yml', jobs())

  const forge = await worktreeOf(repo, 'forge')
  const trees = [await worktreeOf(repo, 'feat/a')]
  const timed = commit(trees[0] ?? '', 'ci.yml', jobs('two'), FIRST)

  trees.push(await worktreeOf(repo, 'feat/b', isStacked ? 'feat/a' : 'master'))
  commit(forge, 'other.ts', 'x\n')
  publish(root, repo, timed)

  const layers = [timed, commit(trees[1] ?? '', 'b.ts', 'b\n', FIRST)].map((own, at): Layer => {
    git(forge, 'cherry-pick', own)
    git(forge, 'push', '-q', 'origin', `+HEAD:refs/pull/${at + 1}/head`)

    return { name: `feat/${at === 0 ? 'a' : 'b'}`, tasks: [], worktree: trees[at] ?? '', pull: at + 1, merged: git(forge, 'rev-parse', 'HEAD'), isByName: false }
  })
  const [a, b] = layers as [Layer, Layer]

  return { repo, a, b, judge: (layer: Layer) => removableOf(engine(), repo, layer, layers) }
}

for (const [when, date] of [['in the same second as', FIRST], ['a second after', NEXT]] as const) {
  test(`a commit never pushed stays on either branch of a stack, made ${when} a merged one that reads the same`, async () => {
    const { repo, a, b, judge } = await mergedJobs(true)

    for (const layer of [a, b]) {
      expect(await judge(layer)).toEqual({ worktree: layer.worktree, head: git(repo, 'rev-parse', layer.name) })
      commit(layer.worktree, 'ci.yml', jobs('one', 'two'), date)
      expect(await judge(layer)).toMatchObject({ reason: expect.stringMatching(UNMERGED) })
    }
  })
}

test('a commit never pushed stays when the only one that reads the same is of a branch it was not cut from', async () => {
  const { b, judge } = await mergedJobs(false)

  expect(await judge(b)).toMatchObject({ worktree: b.worktree })
  commit(b.worktree, 'ci.yml', jobs('one'), NEXT)
  expect(await judge(b)).toMatchObject({ reason: expect.stringMatching(UNMERGED) })
})

test('a branch with no commit of its own yet stays beside an old merged pull request of its name, and a rebased one found by name goes', async () => {
  const { $, repo, layers, a, c } = await mergedStack()
  const worktree = await worktreeOf(repo, 'feat/new', a.name)
  const old = git(repo, 'commit-tree', '-p', 'master', '-m', 'old', 'master^{tree}')
  const unbuilt = { name: 'feat/new', tasks: [], worktree, pull: 9, merged: old, isByName: true }

  git(repo, 'push', '-q', 'origin', `${old}:refs/pull/9/head`)

  expect(await removableOf($, repo, unbuilt, [a, unbuilt])).toMatchObject({ reason: expect.stringContaining(`#9, a merged pull request of its name, does not have its last commit ${a.merged.slice(0, 8)}`) })
  expect(await removableOf($, repo, { ...c, isByName: true }, layers)).toEqual({ worktree: c.worktree, head: git(repo, 'rev-parse', c.name) })
})
