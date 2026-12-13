import { expect, test } from 'claude-code/testing'

import { commitPlan } from '../items/git'
import { PATH, PLAN_DIR, STAGING, STATUS, stub, TREE } from './git-kit'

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
