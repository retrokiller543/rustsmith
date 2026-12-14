import { expect, test } from 'claude-code/testing'

import { type ActItem } from '../items/model'
import { bareBranches, FOLDER, planOf } from './items-kit'
import { REQUEST, ROOT } from './fixtures'
import { openTab, texts } from './session-kit'
import { ACT, BUILT_ACT, drawnAt, forgeOf, pull, READ_THREADS, startWork } from './work-tab-kit'

const MANY = planOf('many', bareBranches(60, 'feat'))

test('an attached item whose pull request failed its CI is not drawn as green', async ($, on) => {
  await startWork($, on, [BUILT_ACT], [pull({ checks: ['FAILURE'] })])

  const failed = await drawnAt($, 60)

  expect(failed).toContain('1 of 1 pull request held')
  expect(failed).not.toContain('green, not handed off yet')
})

test('more other work than the tab lists is counted, and the branches of the attached item are bounded too', async ($, on) => {
  const acts = Array.from({ length: 30 }, (_, at): ActItem => ({ ...ACT, goal: `work ${at}`, branch: { ...ACT.branch, name: `fix/${at}` } }))
  const many = planOf('many', bareBranches(70, 'feat'))

  await startWork($, on, [...acts, many])

  const ui = await openTab($, 'work', 60)

  await ui.press({ key: 'toggle-other' })

  const drawn = await texts(ui)

  expect(drawn.filter(text => /^fix\/\d+ · /.test(text))).toHaveLength(12)
  expect(drawn).toContain('18 more items not shown')
  expect(drawn).toContain('10 more branches not shown')
  await ui.unmount()
})

test('the pull requests of the watch past the limit are counted', async ($, on) => {
  const pulls = Array.from({ length: 10 }, (_, at) => ({ number: 20 + at, branch: ACT.branch.name, worktree: FOLDER }))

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
