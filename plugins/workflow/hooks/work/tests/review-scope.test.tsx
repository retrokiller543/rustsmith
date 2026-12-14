import { expect, test } from 'claude-code/testing'

import { recordsDir } from '../record-files'
import { ROOT } from './fixtures'
import { BOTTOM, FOLDER } from './items-kit'
import { registeredPlan, start } from './registered-kit'
import { keptScope, unreadableScope } from './scope-kit'
import { openTab, texts } from './session-kit'
import { attachedTo } from './work-tab-kit'

/** A review of a branch with one finding that waits on the person. */
function reviewOf(branch: string): string {
  return JSON.stringify({ version: 1, branch, head: 'abc', at: '2026-12-10T16:40:00Z', scope: 'working tree', verdict: 'failing', results: [{ id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'a.ts', text: 'decide on a test' }], tools: [] })
}

const FILES = { [`${recordsDir(FOLDER, BOTTOM)}/review.json`]: reviewOf(BOTTOM), [`${recordsDir(ROOT, 'main')}/review.json`]: reviewOf('main') }

test('with work attached the review of its worktrees is drawn, and the review of a worktree no work holds is not', async ($, on) => {
  attachedTo(on, 'plan:2026-12-12-export')
  await start($, on, registeredPlan(), { files: FILES })

  const ui = await openTab($, 'review')
  const drawn = await texts(ui)

  expect(drawn.some(text => text.includes(BOTTOM))).toBe(true)
  expect(drawn.some(text => text.includes('main'))).toBe(false)
  await ui.unmount()
})

test('without attached work the review of the worktrees no work holds is drawn, and that of a worktree work holds is not', async ($, on) => {
  keptScope(on, { kind: 'none' })
  await start($, on, registeredPlan(), { files: FILES })

  const ui = await openTab($, 'review')
  const drawn = await texts(ui)

  expect(drawn.some(text => text.includes('main'))).toBe(true)
  expect(drawn.some(text => text.includes(BOTTOM))).toBe(false)
  await ui.unmount()
})

test('a scope that cannot be read is told in place of the Review tab', async ($, on) => {
  unreadableScope(on, 'no state here')
  await start($, on, registeredPlan(), { files: FILES })

  const ui = await openTab($, 'review')

  expect((await texts(ui)).some(text => text.startsWith('Review could not be drawn: ') && text.includes('no state here'))).toBe(true)
  await ui.unmount()
})
