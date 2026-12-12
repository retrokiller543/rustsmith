import { expect, test } from 'claude-code/testing'

import { BOTTOM, COPY, FOLDER, SLUG } from './items-kit'
import { gate, listed, REGISTERED, registeredPlan, start, tick } from './registered-kit'
import { ROOT } from './fixtures'
import { openTab, spawnImplementer, spawnReviewer, texts } from './session-kit'
import { gateRow } from './status-kit'

const OPEN_ROW = gateRow('F1', 'a.ts', 'open')
const OTHER = { ...registeredPlan(), slug: 'other', draft: `${ROOT}/.tasks/drafts/other/plan.md` }
const OTHER_COPY = `${FOLDER}/docs/plans/other/plan.md`

/** The row of a unit and the Review line as the tab drew them: the unit's texts joined, then the Review line. */
async function shown($: Parameters<typeof openTab>[0]): Promise<{ t1: string; review: string }> {
  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)
  const at = drawn.indexOf('T1 Writer')
  const review = drawn.indexOf('Review')

  await ui.unmount()

  return { t1: `${drawn[at - 1]?.trim()} ${drawn[at]}${drawn[at + 1]}`, review: `${drawn[review - 1]?.trim()} ${drawn[review]}${drawn[review + 1]}` }
}

test('a pass the gate tool did not write is no pass: the task is work complete and the branch has not passed', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [{ ...gate(FOLDER, BOTTOM, 'pass'), isWritten: false }] }, { bottom: tick(REGISTERED, 'T1') })

  expect(await shown($)).toEqual({ t1: '◐ T1 Writer · work complete · junior', review: '○ Review · 0/3 branches passed' })
})

test('a pass that no longer covers the tree is no pass either', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass', { head: 'old' })] }, { bottom: tick(REGISTERED, 'T1') })
  expect((await shown($)).t1).toBe('◐ T1 Writer · work complete · junior')
})

test('a pass of a plan gate is no pass', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [gate(FOLDER, BOTTOM, 'pass', { kind: 'plan' })] }, { bottom: tick(REGISTERED, 'T1') })
  expect(await shown($)).toEqual({ t1: '◐ T1 Writer · work complete · junior', review: '○ Review · 0/3 branches passed' })
})

test('the gate of a branch other than the registered one, checked out in its worktree, counts for nothing', async ($, on) => {
  const commands = { 'git worktree list --porcelain': { stdout: listed('feat/zzz') } }

  await start($, on, registeredPlan(), { commands, gates: [gate(FOLDER, 'feat/zzz', 'pass')] }, { bottom: tick(REGISTERED, 'T1') })

  expect(await shown($)).toEqual({ t1: '◐ T1 Writer · work complete · junior', review: '○ Review · 0/3 branches passed' })
})

test('a running reviewer makes a ticked task reviewing', async ($, on) => {
  await start($, on, registeredPlan(), {}, { bottom: tick(REGISTERED, 'T1') })
  await spawnReviewer($, 'rules:reviewer', `**Worktree:** ${FOLDER}\nReview the working tree against GENERAL-2.`)

  expect((await shown($)).t1).toBe('◎ T1 Writer · reviewing · junior')
})

test('a plan that is not registered gets the statuses a registered one gets: an open row in the files of a unit makes it fixing', async ($, on) => {
  const files = { files: { [OTHER_COPY]: tick(REGISTERED, 'T1') } }
  const dirs = { dirs: { [FOLDER]: [], [`${FOLDER}/docs/plans`]: [SLUG, 'other'] } }

  await start($, on, OTHER, { ...files, ...dirs, gates: [gate(FOLDER, BOTTOM, 'fixing', { rows: [OPEN_ROW] })] }, { bottom: tick(REGISTERED, 'T1') })
  await spawnImplementer($, 'Build T1 of the plan', 'Writer', FOLDER)

  expect((await shown($)).t1).toBe('● T1 Writer · fixing · junior')
})

test('a copy a link leads away from its place is named on the tab, not hidden', async ($, on) => {
  await start($, on, registeredPlan(), { files: { [OTHER_COPY]: tick(REGISTERED, 'T1') }, links: { [COPY]: OTHER_COPY } })

  const ui = await openTab($, 'tasks')

  expect((await texts(ui)).map(text => text.trim())).toContain(`${COPY} is not the plan ${SLUG}: a link leads it to ${OTHER_COPY}.`)
  await ui.unmount()
})

test('a reviewer running in a worktree that has another branch checked out does not make the task of this branch reviewing', async ($, on) => {
  const commands = { 'git worktree list --porcelain': { stdout: listed('feat/zzz') } }

  await start($, on, registeredPlan(), { commands }, { bottom: tick(REGISTERED, 'T1') })
  await spawnReviewer($, 'rules:reviewer', `**Worktree:** ${FOLDER}\nReview the working tree against GENERAL-2.`)

  expect((await shown($)).t1).toBe('◐ T1 Writer · work complete · junior')
})
