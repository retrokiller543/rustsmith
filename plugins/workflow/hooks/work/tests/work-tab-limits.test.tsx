import { expect, test } from 'claude-code/testing'

import { type ActItem } from '../items/model'
import { bareBranches, BOTTOM, FOLDER, planOf } from './items-kit'
import { REQUEST, ROOT } from './fixtures'
import { openTab, texts } from './session-kit'
import { ACT, BUILT_ACT, drawnAt, forgeOf, OTHER, pull, READ_THREADS, startWork } from './work-tab-kit'

const MANY = planOf('many', bareBranches(60, 'feat'))

test('an item reached after the branches are used up is not drawn as green when its CI failed', async ($, on) => {
  await startWork($, on, [BUILT_ACT, MANY], [pull({ checks: ['FAILURE'] })])

  const failed = await drawnAt($, 60)

  expect(failed).toContain('1 of 1 pull request held')
  expect(failed).not.toContain('green, not handed off yet')
})

test('an item reached after the branches are used up says its facts were not read when its threads were not', async ($, on) => {
  await startWork($, on, [BUILT_ACT, MANY], [pull()])

  const unread = await drawnAt($, 60)

  expect(unread).toEqual(expect.arrayContaining(['green so far, some facts not read', ' GREEN ? ']))
  expect(unread).not.toContain('green, not handed off yet')
})

test('a folded item draws no branches, so it takes none off the budget of the item that is unfolded after it', async ($, on) => {
  const folded = planOf('folded', bareBranches(60, 'one'))
  const unfolded = planOf('unfolded', bareBranches(5, 'two'))

  await startWork($, on, [unfolded, folded, ACT])

  const ui = await openTab($, 'work', 60)

  await ui.press({ key: 'toggle-item-plan:unfolded' })

  const drawn = await texts(ui)

  expect(drawn.filter(text => /^[├└]─ two\/\d$/.test(text))).toHaveLength(5)
  expect(drawn.some(text => text.includes('more branches not shown'))).toBe(false)
  await ui.unmount()
})

test('more items than the tab draws are counted, and the branches of one are bounded too', async ($, on) => {
  const acts = Array.from({ length: 30 }, (_, at): ActItem => ({ ...ACT, goal: `work ${at}`, branch: { ...ACT.branch, name: `fix/${at}` } }))
  const many = planOf('many', bareBranches(70, 'feat'))

  await startWork($, on, [...acts, many])

  const drawn = await drawnAt($, 60)

  expect(drawn.filter(text => /^work \d+$/.test(text))).toHaveLength(11)
  expect(drawn).toContain('19 more items not shown')
  expect(drawn).toContain('10 more branches not shown')
})

test('the pull requests of the watch past the limit are counted', async ($, on) => {
  const pulls = Array.from({ length: 10 }, (_, at) => ({ number: 20 + at, branch: BOTTOM, worktree: FOLDER }))

  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), ...READ_THREADS }, files: { [REQUEST]: JSON.stringify({ pulls, handledThrough: 0, pending: [] }) } })

  const drawn = await drawnAt($, 60)

  expect(drawn.some(text => text.startsWith('WATCH · 10 pull requests'))).toBe(true)
  expect(drawn).toContain('2 more not shown')
})

test('checkouts past the limit are counted', async ($, on) => {
  const listed = Array.from({ length: 15 }, (_, at) => [`worktree ${ROOT}-${at}`, 'HEAD abc', `branch refs/heads/b${at}`, ''].join('\n')).join('\n')

  await startWork($, on, [ACT], [], { commands: { ...forgeOf([]), 'git worktree list --porcelain': { stdout: listed } } })

  const drawn = await drawnAt($, 60)

  expect(drawn.some(text => text.startsWith('OTHER CHECKOUTS · 15 '))).toBe(true)
  expect(drawn).toContain('3 more not shown')
})
