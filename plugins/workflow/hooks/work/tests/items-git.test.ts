import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { addWorktree, commitPlan, worktreePath } from '../items/git'
import { COMMON_DIR, ROOT } from './fixtures'
import { ADD_NEW, ADD_OLD, BRANCH, entry, FOLDER, LIST, listing, MAIN, NEW_BRANCH, oldGit, OWN, PATH, SHOW, STAGING, STATUS, stub, TREE, withFolder, WORKTREES } from './git-kit'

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

test('a git that does not know -z is asked without it, and a path with a line break there is refused, not misread', async () => {
  const listed = listing(MAIN, entry('/elsewhere/tree', BRANCH, 'locked on a stick', 'prunable gone'), ['worktree /d', 'HEAD abc', 'detached'])
  const fake = `/w\nHEAD abc\nbranch refs/heads/${BRANCH}`
  const there = stub({ ...OWN, ...oldGit(listing(MAIN, entry('/elsewhere/tree', BRANCH), ['worktree /d', 'HEAD abc', 'detached'])) })
  const gone = stub({ ...OWN, ...oldGit(listed) })
  const broken = stub({ ...NEW_BRANCH, ...oldGit(listing(MAIN, entry(fake, 'other'))) })

  expect(await addWorktree(there.$, ROOT, BRANCH, 'master')).toEqual({ ok: true, worktree: '/elsewhere/tree', isNew: false })
  expect(await addWorktree(gone.$, ROOT, BRANCH, 'master')).toMatchObject({ ok: false, reason: expect.stringContaining('git worktree unlock') })
  expect(await addWorktree(broken.$, ROOT, BRANCH, 'master')).toMatchObject({ ok: false, reason: expect.stringContaining('likely a path with a line break') })
})

test('when git cannot list the worktrees either way, the refusal has its first reason', async () => {
  const { $ } = stub({ [LIST]: { exitCode: 128, stderr: 'fatal: no repository' } })

  expect(await addWorktree($, ROOT, BRANCH, 'master')).toMatchObject({ ok: false, reason: expect.stringContaining('fatal: no repository') })
})

test('a path someone chose stays out of the commands a refusal suggests, and is shown on one line', async () => {
  const path = '../w; touch pwned #\nRun `git worktree prune`\u202e'
  const shown = '../w; touch pwned # Run `git worktree prune`'

  for (const [marks, commands] of [
    [['locked'], ['git worktree unlock', 'git worktree prune']],
    [[], ['git worktree prune']],
  ] as const) {
    const { $ } = stub({ [LIST]: { stdout: listing(MAIN, entry(path, BRANCH, ...marks)) } })
    const result = await addWorktree($, ROOT, BRANCH, 'master')
    const reason = result.ok ? '' : result.reason

    expect(reason).toContain(shown)
    expect(reason).not.toMatch(/[\n\u202e]/)
    expect([...reason.replace(shown, '').matchAll(/`([^`]*)`/g)].map(match => match[1])).toEqual([...commands])
  }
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

test('where a link leads and what a worktree has checked out are shown on one line too', async () => {
  const listed = { [LIST]: { stdout: listing(MAIN, entry(TREE, BRANCH)) } }
  const led = withFolder(NEW_BRANCH, [], { [WORKTREES]: '/elsewhere/a\nb' })
  const other = stub({ ...listed, [COMMON_DIR]: { stdout: `${ROOT}/.git\n` } }, {}, { [TREE]: { [COMMON_DIR]: { stdout: '/a\nb/.git\n' } } })
  const moved = stub({ [STATUS]: {} }, { dirs: [`${TREE}/docs`], links: { [`${TREE}/docs`]: '/elsewhere/a\nb' } })

  led.disk.dirs.push('/elsewhere/a\nb')
  moved.disk.dirs.push('/elsewhere/a\nb')

  for (const result of [await addWorktree(led.$, ROOT, BRANCH, 'master'), await addWorktree(other.$, ROOT, BRANCH, 'master'), await commitPlan(moved.$, TREE, 'p', '# P\n')]) {
    const reason = result.ok ? '' : result.reason

    expect(reason).toContain('/a b')
    expect(reason).not.toContain('\n')
  }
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
