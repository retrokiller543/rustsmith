import { expect, test } from 'claude-code/testing'

import { attaching } from '../scope/command'
import { attachedTitle } from '../scope/title'
import { mountInbox, openReader } from './inbox-kit'
import { UPPER } from './items-kit'
import { registeredPlan, UPPER_FOLDER } from './registered-kit'
import { board } from '../state'
import { boardTest, checkoutAtPath, entryOf, planIn, REPO_A, REPO_B, setBoard, unreadableScope } from './scope-kit'
import type { TestEngine } from './fixtures'
import { openTab, runWork, tabLabels, titleDrawn } from './session-kit'
import { openWorkbench } from './workbench-kit'
import { ACT, OTHER, startWork } from './work-tab-kit'

const TWO_REPOS = [planIn('same', '/w/app-same', REPO_A), planIn('same', '/w/other-same', REPO_B), planIn('solo', '/w/app-solo', REPO_A)]

boardTest('a plan is picked by its slug and by any branch of it, and an act by its branch', () => {
  setBoard([planIn('plan', '/w/app-plan'), entryOf(ACT)])

  expect(attaching('plan').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:plan' })
  expect(attaching('feat/plan').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:plan' })
  expect(attaching(ACT.branch.name).scope).toMatchObject({ kind: 'item', repo: REPO_A })
  expect(attaching('plan').text).toBe('Attached Plan plan.')
})

boardTest('an unknown name changes nothing and lists what can be attached', () => {
  setBoard([planIn('plan', '/w/app-plan'), entryOf(ACT)])

  const { scope, text } = attaching('nothing')

  expect(scope).toBeNull()
  expect(text).toBe(`No work is named nothing. Attach one of: plan, ${ACT.branch.name}.`)
})

boardTest('no name changes nothing and lists what can be attached', () => {
  setBoard([planIn('plan', '/w/app-plan')])

  expect(attaching('')).toEqual({ scope: null, text: 'Say which work to attach. Attach one of: plan.' })
})

boardTest('with nothing registered the list says so', () => {
  setBoard([])

  expect(attaching('x').text).toBe('No work is named x. No work is registered, so nothing can be attached.')
})

boardTest('a repository whose work items were not read is named, and nothing says that no work is registered', () => {
  setBoard([], [checkoutAtPath('/w/app-main', REPO_A)])
  board.itemsRead = new Set()

  expect(attaching('x').text).toBe(`No work is named x. The work items of ${REPO_A} could not be read. Nothing can be attached.`)
  expect(attaching('x').text).not.toContain('No work is registered')
})

boardTest('a repository whose work items were not read is named beside the work that can be attached', () => {
  setBoard([planIn('plan', '/w/app-plan')], [checkoutAtPath('/w/app-plan', REPO_A), checkoutAtPath('/w/other-main', REPO_B)])
  board.itemsRead = new Set([REPO_A])

  expect(attaching('x').text).toBe(`No work is named x. Attach one of: plan. The work items of ${REPO_B} could not be read.`)
})

boardTest('a name two repositories hold changes nothing and lists them with their folders, and the folder picks one', () => {
  setBoard(TWO_REPOS)

  const { scope, text } = attaching('same')

  expect(scope).toBeNull()
  expect(text).toBe('same names several works; say which: app:same, other:same.')
  expect(attaching('other:same').scope).toEqual({ kind: 'item', repo: REPO_B, id: 'plan:same' })
  expect(attaching('app:same').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:same' })
  expect(attaching('solo').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:solo' })
})

boardTest('works of several repositories are listed with the folder of each', () => {
  setBoard(TWO_REPOS)

  expect(attaching('x').text).toBe('No work is named x. Attach one of: app:same, other:same, app:solo.')
})

boardTest('none detaches and is not a name of work', () => {
  setBoard([planIn('none', '/w/app-none')])

  expect(attaching('none')).toEqual({ scope: { kind: 'none' }, text: 'No work is attached now.' })
})

boardTest('the title names a plan or a branch, says when another session built it, and says when nothing is attached', () => {
  expect(attachedTitle(planIn('plan', null))).toBe('Plan plan')
  expect(attachedTitle(entryOf(ACT))).toBe(`Work ${ACT.branch.name}`)
  expect(attachedTitle(planIn('theirs', null, REPO_A, false))).toBe('Plan theirs · built by another session')
  expect(attachedTitle(null)).toBe('No work attached')
})

/** The name of the attached work a mounted view drew, which is then unmounted. */
async function titleOf(ui: Parameters<typeof titleDrawn>[0]): Promise<string | undefined> {
  const title = await titleDrawn(ui)

  await ui.unmount()

  return title
}

/** The name of the attached work a tab drew when it was opened. */
async function titleOn($: TestEngine, tab: Parameters<typeof openTab>[1], columns?: number): Promise<string | undefined> {
  return titleOf(await openTab($, tab, columns))
}

test('/work attach with a slug attaches that work, opens the Work tab on it and says what was attached', async ($, on) => {
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])

  expect(await runWork($, 'attach their-plan')).toBe('Attached Plan their-plan · built by another session. Work sidebar opened on Work.')
  expect(await titleOn($, 'work')).toBe('Plan their-plan · built by another session')
})

test('/work attach with the branch of a plan attaches the plan', async ($, on) => {
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])
  await runWork($, `attach ${UPPER}`)

  expect(await titleOn($, 'tasks')).toBe('Plan 2026-12-12-export')
})

test('/work attach with an unknown name changes nothing, opens nothing and lists what can be attached', async ($, on) => {
  const trace = await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])
  const text = await runWork($, 'attach nope')

  expect(text).toBe('No work is named nope. Attach one of: their-plan, 2026-12-12-export.')
  expect(trace.opens).toEqual([])
  expect(await titleOn($, 'review')).toBe('Plan 2026-12-12-export')
})

test('/work attach with no name lists what can be attached', async ($, on) => {
  await startWork($, on, [OTHER, registeredPlan(UPPER_FOLDER)])

  expect(await runWork($, 'attach')).toBe('Say which work to attach. Attach one of: their-plan, 2026-12-12-export.')
})

test('/work attach none detaches, and every tab then says that no work is attached', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  expect(await runWork($, 'attach none')).toBe('No work is attached now.')

  for (const tab of ['work', 'tasks', 'review'] as const) expect(await titleOn($, tab)).toBe('No work attached')

  expect(await titleOf(await mountInbox($))).toBe('No work attached')
})

test('the name is drawn under the tab bar of every tab, in the Reader and in the Workbench', async ($, on) => {
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])
  await runWork($, 'attach 2026-12-12-export')

  for (const tab of ['work', 'tasks', 'review'] as const) expect(await titleOn($, tab)).toBe('Plan 2026-12-12-export')

  expect(await titleOf(await mountInbox($))).toBe('Plan 2026-12-12-export')
  expect(await titleOf(await openReader($))).toBe('Plan 2026-12-12-export')
  expect(await titleOf(await openWorkbench($))).toBe('Plan 2026-12-12-export')
})

test('a name longer than the pane is cut to its columns', async ($, on) => {
  await startWork($, on, [OTHER])
  await runWork($, 'attach their-plan')

  const title = (await titleOn($, 'work', 24)) ?? ''

  expect(title.length).toBeLessThanOrEqual(24)
  expect(title.endsWith('…')).toBe(true)
})

test('a scope that cannot be read is told in the title row, and the tab bar stays', async ($, on) => {
  unreadableScope(on, 'state is locked')
  await startWork($, on, [registeredPlan(UPPER_FOLDER)])

  const ui = await openTab($, 'work')

  expect(await titleDrawn(ui)).toContain('The attached work could not be read')
  expect(await tabLabels(ui)).toEqual(['Work', 'Needs you ?', 'Tasks', 'Review'])
  await ui.unmount()
})
