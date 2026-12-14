import { expect, test } from 'claude-code/testing'

import { attaching } from '../scope/command'
import { attachedTitle } from '../scope/title'
import { mountInbox, openReader } from './inbox-kit'
import { bareBranch, planOf, UPPER } from './items-kit'
import { registeredPlan, UPPER_FOLDER } from './registered-kit'
import { board } from '../state'
import { boardTest, checkoutAtPath, entryOf, planIn, REPO_A, REPO_B, setBoard, unreadableQuestions, unreadableScope } from './scope-kit'
import type { TestEngine } from './fixtures'
import { openTab, runWork, tabLabels, titleDrawn } from './session-kit'
import { openWorkbench } from './workbench-kit'
import { ACT, OTHER, startWork } from './work-tab-kit'
import { itemsKey } from '../items/registry'
import { ROOT } from './fixtures'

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

const SAME_FOLDER = [planIn('csv', '/w/csv', '/a/app'), planIn('csv', '/w/csv-b', '/b/app')]

/** The work of the board that a name picks, by its repository. */
function pickedRepos(name: string): (string | undefined)[] {
  return [attaching(name).scope].map(scope => (scope?.kind === 'item' ? scope.repo : undefined))
}

/** Every name an answer lists, each of which is then tried. */
function listedNames(text: string): string[] {
  return (/Attach one of: (.*?)\./.exec(text)?.[1] ?? /say which: (.*)\./.exec(text)?.[1] ?? '').split(', ')
}

boardTest('two repositories of the same folder name and slug are told apart by more parent folders', () => {
  setBoard(SAME_FOLDER)

  const { scope, text } = attaching('app:csv')

  expect(scope).toBeNull()
  expect(text).toBe('app:csv names several works; say which: a/app:csv, b/app:csv.')
  expect(attaching('a/app:csv').scope).toEqual({ kind: 'item', repo: '/a/app', id: 'plan:csv' })
  expect(pickedRepos('b/app:csv')).toEqual(['/b/app'])
  expect(attaching('x').text).toBe('No work is named x. Attach one of: a/app:csv, b/app:csv.')
})

boardTest('two repositories where the whole path of one ends the path of the other are told apart by the whole path, and every listed name picks one work', () => {
  setBoard([planIn('csv', '/w/csv', '/app'), planIn('csv', '/w/csv-b', '/srv/app')])

  const { scope, text } = attaching('app:csv')

  expect(scope).toBeNull()
  expect(text).toBe('app:csv names several works; say which: /app:csv, srv/app:csv.')
  expect(pickedRepos('/app:csv')).toEqual(['/app'])
  expect(pickedRepos('srv/app:csv')).toEqual(['/srv/app'])

  for (const name of listedNames(attaching('x').text)) expect(attaching(name).scope).not.toBeNull()

  expect(listedNames(attaching('x').text)).toHaveLength(2)
})

boardTest('a slug equal to a branch of other work picks the work of that name', () => {
  const holder = entryOf({ ...planOf('other', [bareBranch('csv', { worktree: null })]), session: 's1' })

  setBoard([holder, planIn('csv', '/w/csv')])

  expect(attaching('csv').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:csv' })
  expect(attaching('other').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:other' })
})

boardTest('a slug equal to the branch of an act is told apart by plan: and act:, and each listed name picks one work', () => {
  const act = entryOf({ ...ACT, branch: { ...ACT.branch, name: 'csv' } })

  setBoard([planIn('csv', '/w/csv'), act])

  const { scope, text } = attaching('csv')

  expect(scope).toBeNull()
  expect(text).toBe('csv names several works; say which: plan:csv, act:csv.')
  expect(attaching('plan:csv').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:csv' })
  expect(attaching('act:csv').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'act:csv' })

  for (const name of listedNames(attaching('x').text)) expect(attaching(name).scope).not.toBeNull()
})

boardTest('every name listed in an answer attaches exactly one work', () => {
  setBoard([...SAME_FOLDER, planIn('csv', '/w/csv-c', '/c/other'), entryOf({ ...ACT, branch: { ...ACT.branch, name: 'csv' } }, '/a/app')])

  const names = listedNames(attaching('x').text)

  expect(names).toHaveLength(4)

  for (const name of names) expect(attaching(name).scope).not.toBeNull()
})

boardTest('a registry that became unreadable after an empty read is named, and nothing says that no work is registered', () => {
  setBoard([], [checkoutAtPath('/w/app-main', REPO_A)])
  board.itemsFailed = new Set([REPO_A])

  expect(attaching('x').text).toBe(`No work is named x. The work items of ${REPO_A} could not be read. Nothing can be attached.`)
})

boardTest('a registry that became unreadable after a read with items names the repository beside the old names', () => {
  setBoard([planIn('plan', '/w/app-plan')], [checkoutAtPath('/w/app-plan', REPO_A)])
  board.itemsFailed = new Set([REPO_A])

  expect(attaching('x').text).toBe(`No work is named x. Attach one of: plan. The work items of ${REPO_A} could not be read.`)
})

boardTest('a first refresh that failed does not say that no work is registered', () => {
  setBoard([])

  expect(attaching('x', true).text).toBe('No work is named x. Nothing can be attached.')
  expect(attaching('x', false).text).toContain('No work is registered')
})

test('/work attach after a registry that became unreadable names the repository and keeps the old list', async ($, on) => {
  const trace = await startWork($, on, [OTHER])

  await runWork($, 'attach none')
  trace.store.set(itemsKey(ROOT), { version: 2, items: [] })

  const text = await runWork($, 'attach nope')

  expect(text).toBe(`No work is named nope. Attach one of: their-plan. The work items of ${ROOT} could not be read.`)
})

test('/work attach when the board cannot be read at all does not say that no work is registered, and says why', async ($, on) => {
  unreadableQuestions(on, 'the questions are gone')
  await startWork($, on, [])

  const text = await runWork($, 'attach nope')

  expect(text).toBe('No work is named nope. Nothing can be attached. The board could not be read anew: workflow: $.state.get: the questions are gone.')
  expect(text).not.toContain('No work is registered')
})

boardTest('none detaches and is not a name of work', () => {
  setBoard([planIn('none', '/w/app-none')])

  expect(attaching('none')).toEqual({ scope: { kind: 'none' }, text: 'No work is attached now.' })

  const [listedName] = listedNames(attaching('x').text)

  expect(listedName).toBe('plan:none')
  expect(attaching(listedName ?? '').scope).toEqual({ kind: 'item', repo: REPO_A, id: 'plan:none' })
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
