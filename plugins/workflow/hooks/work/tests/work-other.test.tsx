import { expect } from 'claude-code/testing'

import type { Scope } from '../../../types'
import { itemId } from '../items/model'
import type { Outside } from '../scope/inbox'
import { board } from '../state'
import type { PendingItem } from '../watch/model'
import { type WorkActions, drawWork } from '../view/work'
import { planWork } from '../view/work-plan'
import { refOf } from '../scope/model'
import { drawingPane } from './drawing-kit'
import type { TestEngine, TestOn } from './fixtures'
import { allMerged, bareBranch, planOf } from './items-kit'
import { boardTest as test, checkoutAtPath, entryOf, planIn, REPO_A, REPO_B, setBoard, watchedPull } from './scope-kit'
import { keysOf, labels, texts } from './session-kit'
import { onPressOf } from './view-card-kit'

const MINE = planIn('mine', '/w/app-mine')
const NEWER = planIn('newer', '/w/app-newer')
const THEIRS = planIn('theirs', '/w/app-theirs', REPO_A, false)
const CHECKOUTS = [checkoutAtPath('/w/app-mine', REPO_A, 'feat/mine'), checkoutAtPath('/w/app-newer', REPO_A, 'feat/newer'), checkoutAtPath('/w/app-theirs', REPO_A, 'feat/theirs'), checkoutAtPath('/w/app-stray', REPO_A, 'stray')]
const NONE: Scope = { kind: 'none' }
const NOTHING: Outside = { count: 0, unowned: 0 }

/** A pull request the watch follows on a branch. */
function pullOn(number: number, branch: string) {
  return watchedPull(number, { branch })
}

/** A merged plan of the session whose one branch has a worktree at `worktree`, as the board holds it. */
function doneIn(worktree: string | null, repo = REPO_A, isMine = true) {
  return entryOf({ ...allMerged(planOf('done', [bareBranch('feat/done', { worktree })])), session: isMine ? 's1' : 's2' }, repo, isMine)
}

/** A fix the watch prepared for a pull request, which waits for the person. */
function pendingFor(number: number): PendingItem {
  return { number, id: null, kind: 'fix', summary: `fix #${number}`, draft: null, files: [], digest: `d${number}` }
}

/** The checkouts with the person in the first one, which is in the repository the work tool acts on. */
const HERE = CHECKOUTS.map((checkout, at) => ({ ...checkout, isCurrent: at === 0 }))

/** The scope that attaches to an item. */
function toItem(entry: Parameters<typeof refOf>[0]): Scope {
  return { kind: 'item', ...refOf(entry) }
}

/** The tab as it is drawn from `scope` at 60 columns with nothing unfolded but `unfolded`, in the pane of the test, and what its controls were asked. The pane belongs to the test, so a button is pressed by calling the `onPress` of the last tree drawn. */
function tabDrawn($: TestEngine, on: TestOn) {
  const pane = drawingPane($, on)
  const asked: unknown[][] = []
  const press = (what: string) => (...args: unknown[]) => void asked.push([what, ...args])
  const actions = { toggle: press('toggle'), cleanUp: press('clean-up'), takeOver: press('take-over'), attach: press('attach'), openNeedsYou: async () => undefined } satisfies WorkActions

  let tree: unknown = null

  return {
    asked,
    draw: (scope: Scope, outside: Outside | null = NOTHING, unfolded: string[] = []) =>
      pane.draw(60, elements => {
        tree = drawWork(elements, { plan: planWork(scope, outside), unfolded: new Set(unfolded), waiting: 0, columns: 60 }, actions)

        return tree
      }),
    press: (key: string) => onPressOf(tree, key)?.(),
  }
}

test('two repositories that hold a plan of the same slug are two works, and attaching one shows that one', () => {
  const second = planIn('mine', null, REPO_B, false)

  setBoard([MINE, second], [...CHECKOUTS, checkoutAtPath('/w/other-mine', REPO_B, 'feat/mine')])

  const { attached, other } = planWork(toItem(second), NOTHING)

  expect(attached?.isMine).toBe(false)
  expect(other.items.map(({ repo, ref }) => [repo, ref.repo])).toEqual([['app', REPO_A]])
})

test('without attached work no card is planned, and the registered work of this session comes before that of others', () => {
  setBoard([THEIRS, MINE, NEWER], CHECKOUTS)

  const { attached, other } = planWork(NONE, { count: 3, unowned: 1 })

  expect(attached).toBeNull()
  expect(other.items.map(item => [item.name, item.isMine])).toEqual([['mine', true], ['newer', true], ['theirs', false]])
  expect(other.total).toBe(3)
  expect(other.unowned).toBe(0)
})

test('with attached work the other work counts what waits outside it, and the items that belong to no work, and an unreadable Needs you is unknown', () => {
  setBoard([MINE, NEWER], CHECKOUTS)

  expect(planWork({ kind: 'auto' }, { count: 3, unowned: 1 }).other).toMatchObject({ total: 1, needYou: 3, unowned: 1 })
  expect(planWork({ kind: 'auto' }, null).other).toMatchObject({ needYou: null, unowned: 0 })
})

test('the watched pull requests of the attached work stay, and the others go under the other work', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)
  board.watch = { pulls: [pullOn(1, 'feat/mine'), pullOn(2, 'feat/theirs'), pullOn(3, 'stray')], pending: 2, items: [], done: [], problems: ['cannot read'] }

  const attachedTo = planWork(toItem(MINE), NOTHING)
  const unattached = planWork(NONE, NOTHING)

  expect(attachedTo.watch?.pulls.map(pull => pull.number)).toEqual([1])
  expect(attachedTo.pullsElsewhere.map(pull => pull.number)).toEqual([2, 3])
  expect(attachedTo.watch).toMatchObject({ pending: 0, problems: ['cannot read'] })
  expect(unattached.watch).toMatchObject({ pending: 2 })
  expect(unattached.watch?.pulls.map(pull => pull.number)).toEqual([3])
  expect(unattached.pullsElsewhere.map(pull => pull.number)).toEqual([1, 2])
})

test('the watch of the attached work counts only the entries that wait for its pull requests', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)
  board.watch = { pulls: [pullOn(1, 'feat/mine'), pullOn(2, 'feat/theirs')], pending: 1, items: [pendingFor(2)], done: [], problems: [] }

  expect(planWork(toItem(MINE), NOTHING).watch).toMatchObject({ pulls: [{ number: 1 }], pending: 0 })
  expect(planWork(toItem(THEIRS), NOTHING).watch).toMatchObject({ pulls: [{ number: 2 }], pending: 1 })
  expect(planWork(NONE, NOTHING).watch).toBeNull()
  board.watch = { pulls: [pullOn(2, 'feat/theirs')], pending: 1, items: [pendingFor(2)], done: [], problems: [] }
  expect(planWork(toItem(MINE), NOTHING).watch).toBeNull()
})

test('an entry for a pull request the watch does not follow is counted only when nothing is attached', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)
  board.watch = { pulls: [pullOn(1, 'feat/mine')], pending: 1, items: [pendingFor(9)], done: [], problems: [] }

  expect(planWork(toItem(MINE), NOTHING).watch).toMatchObject({ pulls: [{ number: 1 }], pending: 0 })
  expect(planWork(NONE, NOTHING).watch).toMatchObject({ pulls: [], pending: 1 })
})

test('work of another session can be taken over only when that session is gone and the work is not merged', () => {
  setBoard([THEIRS, MINE], CHECKOUTS)
  expect(planWork(toItem(THEIRS), NOTHING).attached?.takeOver).toBeNull()
  board.gone = new Set(['s2'])
  expect(planWork(toItem(THEIRS), NOTHING).attached?.takeOver).toBe('theirs')
  expect(planWork(toItem(MINE), NOTHING).attached?.takeOver).toBeNull()

  const merged = doneIn(null, REPO_A, false)

  setBoard([merged], CHECKOUTS)
  expect(planWork(toItem(merged), NOTHING).attached?.takeOver).toBeNull()
})

test('keys of other work that repeat across repositories, or that the number of another one would take, stay different', async ($, on) => {
  const same = [planIn('same', null, REPO_A), planIn('same', null, REPO_B), planIn('same-2', null, REPO_A)]

  setBoard([MINE, ...same], [...HERE, checkoutAtPath('/w/other-same', REPO_B, 'feat/same')])

  const ui = await tabDrawn($, on).draw({ kind: 'auto' }, NOTHING, ['work-fold:other'])
  const keys = await keysOf(ui)

  expect(keys.filter(key => key.startsWith('attach-other-'))).toHaveLength(3)
  expect(new Set(keys).size).toBe(keys.length)
  expect(same.map(entry => itemId(entry.item))).toEqual(['plan:same', 'plan:same', 'plan:same-2'])
  await ui.unmount()
})

test('the other work is one dim line that is folded at first, and unfolding it lists each item with Attach', async ($, on) => {
  setBoard([THEIRS, MINE, NEWER], CHECKOUTS)

  const tab = tabDrawn($, on)
  const folded = await tab.draw({ kind: 'auto' }, { count: 2, unowned: 0 })

  expect(await texts(folded)).toContain('▸ Other work · 2 · 2 need you')
  expect((await folded.find({ type: 'Text', text: '▸ Other work · 2 · 2 need you' }))?.props.dimColor).toBe(true)
  expect(await labels(folded)).not.toContain('Attach')
  await folded.unmount()

  const open = await tab.draw({ kind: 'auto' }, { count: 2, unowned: 0 }, ['work-fold:other'])

  expect(await texts(open)).toEqual(expect.arrayContaining(['▾ Other work · 2 · 2 need you', 'mine · Build', 'theirs · Build']))
  tab.press('attach-other-plan:mine')
  tab.press('toggle-other')
  expect(tab.asked).toEqual([['attach', { kind: 'item', repo: REPO_A, id: 'plan:mine' }], ['toggle', 'work-fold:other']])
  await open.unmount()
})

test('a part of the line that is zero is left out, one that cannot be read is a question mark, and a line with nothing under it is not drawn', async ($, on) => {
  setBoard([MINE, NEWER], [])

  const tab = tabDrawn($, on)
  const unknown = await tab.draw({ kind: 'auto' }, null)

  expect(await texts(unknown)).toContain('▸ Other work · 1 · ? need you')
  await unknown.unmount()

  const plain = await tab.draw({ kind: 'auto' })

  expect(await texts(plain)).toContain('▸ Other work · 1')
  await plain.unmount()

  setBoard([MINE], [])

  const alone = await tab.draw({ kind: 'auto' }, NOTHING)

  expect((await texts(alone)).some(text => text.includes('Other work'))).toBe(false)
  await alone.unmount()
})

test('what waits and belongs to no work has a row under the line with a button that attaches to none', async ($, on) => {
  setBoard([MINE], [])

  const tab = tabDrawn($, on)
  const ui = await tab.draw({ kind: 'auto' }, { count: 2, unowned: 2 }, ['work-fold:other'])

  expect(await texts(ui)).toEqual(expect.arrayContaining(['▾ Other work · 2 need you', '2 waiting belong to no work']))
  tab.press('attach-none-button')
  expect(tab.asked).toEqual([['attach', { kind: 'none' }]])
  await ui.unmount()
})

test('the row for what belongs to no work says belongs for one and belong for several', async ($, on) => {
  setBoard([MINE], [])

  const tab = tabDrawn($, on)
  const one = await tab.draw({ kind: 'auto' }, { count: 1, unowned: 1 }, ['work-fold:other'])

  expect(await texts(one)).toContain('1 waiting belongs to no work')
  await one.unmount()

  const two = await tab.draw({ kind: 'auto' }, { count: 2, unowned: 2 }, ['work-fold:other'])

  expect(await texts(two)).toContain('2 waiting belong to no work')
  await two.unmount()
})

test('without attached work the other work is open by itself, has no fold to press, and the checkouts no work holds are drawn in its place', async ($, on) => {
  setBoard([THEIRS, MINE], CHECKOUTS)

  const ui = await tabDrawn($, on).draw(NONE, { count: 1, unowned: 0 })
  const drawnTexts = await texts(ui)

  expect(drawnTexts).toEqual(expect.arrayContaining(['Other work · 2 · 1 need you', 'mine · Build', 'theirs · Build']))
  expect(drawnTexts.some(text => text.startsWith('OTHER CHECKOUTS · 2 '))).toBe(true)
  expect(drawnTexts).toContain('stray')
  expect(await keysOf(ui)).not.toContain('toggle-other')
  expect((await labels(ui)).filter(label => label === 'Attach')).toHaveLength(2)
  await ui.unmount()
})

test('Take over is a button on the card of work whose session is gone, and asks for that work by name', async ($, on) => {
  setBoard([THEIRS], HERE)
  board.gone = new Set(['s2'])

  const tab = tabDrawn($, on)
  const ui = await tab.draw(toItem(THEIRS))

  expect(await labels(ui)).toContain('Take over')
  tab.press('take-over-item-plan:theirs')
  expect(tab.asked).toEqual([['take-over', 'theirs']])
  await ui.unmount()
})

test('there is no Take over on work whose session was not found gone', async ($, on) => {
  setBoard([THEIRS], HERE)

  const ui = await tabDrawn($, on).draw(toItem(THEIRS))

  expect(await labels(ui)).not.toContain('Take over')
  await ui.unmount()
})

const ELSEWHERE_THEIRS = planIn('theirs', '/w/other-theirs', REPO_B, false)
const ELSEWHERE_DONE = doneIn('/w/other-done', REPO_B)
const CHECKOUTS_ELSEWHERE = [...HERE, checkoutAtPath('/w/other-theirs', REPO_B, 'feat/theirs'), checkoutAtPath('/w/other-done', REPO_B, 'feat/done')]

test('Clean up is offered for merged work of this session in the repository the work tool acts on', async ($, on) => {
  const here = doneIn('/w/app-done')

  setBoard([here], [...HERE, checkoutAtPath('/w/app-done', REPO_A, 'feat/done')])

  const tab = tabDrawn($, on)
  const cleanUp = await tab.draw(toItem(here))

  expect(await labels(cleanUp)).toContain('Clean up')
  await cleanUp.unmount()
})

test('Take over is not offered for work of a gone session in another repository than the one the work tool acts on', async ($, on) => {
  setBoard([ELSEWHERE_THEIRS], CHECKOUTS_ELSEWHERE)
  board.gone = new Set(['s2'])

  const ui = await tabDrawn($, on).draw(toItem(ELSEWHERE_THEIRS))

  expect(await labels(ui)).not.toContain('Take over')
  await ui.unmount()
})

test('Clean up is not offered for merged work of this session in another repository than the one the work tool acts on, though its status says so', async ($, on) => {
  setBoard([ELSEWHERE_DONE], CHECKOUTS_ELSEWHERE)

  const ui = await tabDrawn($, on).draw(toItem(ELSEWHERE_DONE))

  expect(await labels(ui)).not.toContain('Clean up')
  expect(await texts(ui)).toContain('1 worktree can be cleaned up')
  await ui.unmount()
})

test('a watched pull request stands with the work whose checkout it names, also when works of two repositories hold a branch of that name', () => {
  const app = planIn('x', '/w/app-x', REPO_A)
  const other = planIn('x', '/w/other-x', REPO_B)

  setBoard([app, other], [checkoutAtPath('/w/app-x', REPO_A, 'feat/x'), checkoutAtPath('/w/other-x', REPO_B, 'feat/x')])
  board.watch = { pulls: [watchedPull(1, { branch: 'feat/x', worktree: '/w/app-x' }), watchedPull(2, { branch: 'feat/x', worktree: '/w/other-x' })], pending: 0, items: [], done: [], problems: [] }

  const first = planWork(toItem(app), NOTHING)
  const second = planWork(toItem(other), NOTHING)

  expect(first.watch?.pulls.map(pull => pull.number)).toEqual([1])
  expect(first.pullsElsewhere.map(pull => pull.number)).toEqual([2])
  expect(second.watch?.pulls.map(pull => pull.number)).toEqual([2])
  expect(second.pullsElsewhere.map(pull => pull.number)).toEqual([1])
})
