import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { branchNames, branchOf, findPlan } from '../plan'

/** The slug of the plan `findPlan` takes for a branch among these, named by their slugs. */
async function found(branch: string, plans: Record<string, string>): Promise<string | null> {
  const list = async () => Object.keys(plans).map(name => ({ name, kind: 'dir' }))
  const plan = await findPlan({ fs: { list } } as unknown as EngineInterface, '/w', branch, async path => plans[path.split('/').at(-2) ?? ''] ?? null)

  return plan?.slug ?? null
}

test('the branch is read from the Branch line outside code fences', () => {
  expect(branchOf('# P\n\n**Branch:** feat/20/24-task-waves\n')).toEqual('feat/20/24-task-waves')
  expect(branchOf('# P')).toBeNull()
  expect(branchOf('```\n**Branch:** x\n```')).toBeNull()
  expect(branchNames('**Branch:** a\n\n**Branch:** b, later\n')).toEqual(['a', 'b'])
})

test('a plan is found by its first Branch line alone', async () => {
  const plan = '# P\n\n**Branch:** feat/a\n\n## Deviations\n\n- moved\n**Branch:** feat/other\n'

  expect(await found('feat/a', { p: plan })).toBe('p')
  expect(await found('feat/other', { p: plan })).toBeNull()
})

test('a plan of a branch whose name only starts the same is not found', async () => {
  expect(await found('feat/a', { p: '**Branch:** feat/a-2\n' })).toBeNull()
  expect(await found('feat/a', { one: '**Branch:** feat/a\n', two: '**Branch:** feat/a-2\n' })).toBe('one')
})

test('a plan is found when text follows the name on its Branch line', async () => {
  for (const rest of ['', ' ', ' (base `master`)', ' — stacked on feat/b', ', from master', '; new', '.', '\r']) {
    expect(await found('feat/v1.2', { p: `# P\n\n**Branch:** feat/v1.2${rest}\n\nText\n` })).toBe('p')
  }
})
