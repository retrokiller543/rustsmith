import type { EngineInterface } from 'claude-code'
import { expect } from 'claude-code/testing'

import type { Question, QuestionBook } from '../../../types'
import { questionIdentity, readAsked } from '../inbox/asked'
import { collectInbox, questionKey } from '../inbox/collect'
import type { Consent } from '../items/model'
import { inScope, noticeableInbox, scopedInbox } from '../scope/inbox'
import { AUTO, refOf } from '../scope/model'
import { board } from '../state'
import type { PendingItem, PullView } from '../watch/model'
import { fakeEngine } from './engine-kit'
import { questionWith } from './questions-kit'
import { boardTest, checkoutAtPath, planIn, REPO_A, REPO_B, setBoard } from './scope-kit'

const MINE = planIn('mine', '/w/app-mine')
const THEIRS = planIn('theirs', '/w/app-theirs', REPO_A, false)
const OTHER = planIn('other', null, REPO_B)
const GONE = { repo: REPO_A, id: 'plan:gone' }
const HANDED = { ...MINE, item: { ...MINE.item, handedOffAt: 'then', handoff: 'done' } }
const CHECKOUTS = [checkoutAtPath('/w/app-mine', REPO_A, 'feat/mine'), checkoutAtPath('/w/app-theirs', REPO_A, 'feat/theirs')]
const BOOK = { next: 2, open: [questionWith([], { worktree: '/w/app-theirs' })] }
const READY = { repo: REPO_A, slug: 'mine', digest: 'd', title: 'Mine', detail: '', text: '' }
const CONSENT: Consent = { repo: REPO_A, kind: 'take-over', id: 'plan:theirs', approvedAt: null, owner: 's2', asker: 's1', title: 'Take it', detail: '', askedAt: 'then' }
const PENDING: PendingItem = { number: 7, id: null, kind: 'reply', summary: 'yes', draft: null, files: [], digest: 'x' }
const PULL = { number: 7, branch: 'feat/theirs' } as PullView

/** Makes the session one that asked these questions itself, and no other. */
async function askedHere(open: readonly Question[]) {
  await readAsked(fakeEngine({ stored: { asked: open.map(questionIdentity) } }).$)
}

/** The work each item of the inbox belongs to and why it is held, by kind. */
function owners(book: QuestionBook = { next: 1, open: [] }) {
  return Object.fromEntries(collectInbox(book).map(item => [item.kind, { work: item.work, held: item.held }]))
}

boardTest('a ready draft, a consent and a handed over notice belong to the work they name', () => {
  setBoard([HANDED, THEIRS])
  board.readyPlans.set(REPO_A, [READY])
  board.consents.set(REPO_A, [CONSENT])

  expect(owners()).toEqual({
    ready: { work: refOf(MINE), held: undefined },
    consent: { work: refOf(THEIRS), held: undefined },
    handoff: { work: refOf(MINE), held: undefined },
  })
})

boardTest('a ready draft of a plan that another session took over since is not held, as its answer is kept in the shared store', () => {
  setBoard([THEIRS])
  board.readyPlans.set(REPO_A, [{ ...READY, slug: 'theirs' }])

  expect(owners()).toEqual({ ready: { work: refOf(THEIRS), held: undefined } })
})

boardTest('a question belongs to the work that holds its worktree, and is held when another session holds it', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)

  expect(owners(BOOK)).toEqual({ question: { work: refOf(THEIRS), held: 'elsewhere' } })
})

boardTest('a question without a worktree of any work belongs to the work its Work line names', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)

  expect(owners({ next: 2, open: [questionWith([], { worktree: '/w/elsewhere', work: refOf(MINE) })] })).toEqual({ question: { work: refOf(MINE), held: undefined } })
})

boardTest('a question of work that is no longer registered belongs to none, and a pending reply belongs to the work of its pull request\'s branch without being held', () => {
  setBoard([THEIRS], CHECKOUTS)
  board.watch = { pulls: [PULL], pending: 1, items: [PENDING], done: [], problems: [] }

  expect(owners({ next: 2, open: [questionWith([], { worktree: '/w/elsewhere', work: refOf(MINE) })] })).toEqual({
    question: { work: null, held: undefined },
    approval: { work: refOf(THEIRS), held: undefined },
  })
})

boardTest('the items shown are those of the attached work, and without attached work those of none', () => {
  const nobodys = questionWith([], { id: 'Q2', worktree: '/w/elsewhere' })

  setBoard([MINE, THEIRS], CHECKOUTS)
  board.watch = { pulls: [PULL], pending: 1, items: [PENDING], done: [], problems: [] }

  const items = collectInbox({ next: 3, open: [...BOOK.open, nobodys] })

  expect(items).toHaveLength(3)
  expect(inScope(items, AUTO)).toEqual([])
  expect(inScope(items, { kind: 'item', ...refOf(THEIRS) }).map(item => item.kind)).toEqual(['question', 'approval'])
  expect(inScope(items, { kind: 'none' }).map(item => item.key)).toEqual([questionKey(nobodys)])
})

for (const { what, read } of [
  { what: 'shown', read: async ($: EngineInterface, book: QuestionBook) => scopedInbox($, book) },
  { what: 'announced', read: async ($: EngineInterface, book: QuestionBook) => (await noticeableInbox($, book)).noticeable },
]) {
  boardTest(`the items ${what} are of the board the scope resolves on, also when work is registered while the scope is read`, async () => {
    const { $ } = fakeEngine({ stored: { scope: AUTO } })
    const get = $.state.get.bind($.state)
    const book = { next: 2, open: [questionWith([], { worktree: '/w/app-mine' })] }

    setBoard([], CHECKOUTS)
    Object.assign($.state, { get: async (ref: never) => (setBoard([MINE], CHECKOUTS), get(ref)) })

    expect((await read($, book)).map(item => item.kind)).toEqual(['question'])
  })
}

for (const { what, items, extra, work } of [
  { what: 'that holds its worktree, when that is its own, whatever its Work line names', items: [MINE, OTHER], extra: { worktree: '/w/app-mine', work: refOf(OTHER) }, work: refOf(MINE) },
  { what: 'its Work line names, when another session holds its worktree', items: [MINE, THEIRS], extra: { worktree: '/w/app-theirs', work: refOf(MINE) }, work: refOf(MINE) },
  { what: 'its Work line names, also when that is in another repository than its worktree', items: [MINE, OTHER], extra: { worktree: '/w/elsewhere', work: refOf(OTHER) }, work: refOf(OTHER) },
  { what: 'it registered since, for a question without a Work line', items: [THEIRS, MINE], extra: { worktree: '/w/app-theirs' }, work: refOf(MINE) },
  { what: 'it registered last, for a Work line that names work no longer registered', items: [OTHER, MINE], extra: { worktree: '/w/elsewhere', work: GONE }, work: refOf(MINE) },
  { what: 'of none, when another session holds its worktree and it has none of its own', items: [THEIRS], extra: { worktree: '/w/app-theirs' }, work: null },
  { what: 'of none, when no work holds its worktree and it has none of its own', items: [THEIRS], extra: { worktree: '/w/elsewhere' }, work: null },
]) {
  boardTest(`a question this session asked belongs to the work ${what}, and is never held`, async () => {
    const open = [questionWith([], extra)]

    setBoard(items, CHECKOUTS)
    await askedHere(open)

    expect(owners({ next: 2, open })).toEqual({ question: { work, held: undefined } })
    await askedHere([])
  })
}

boardTest('a question this session asks about a worktree that another session holds is shown and announced while it has no work of its own', async () => {
  const { $ } = fakeEngine({ stored: { scope: AUTO } })
  const open = [questionWith([], { worktree: '/w/app-theirs' })]
  const book = { next: 2, open }

  setBoard([THEIRS], CHECKOUTS)
  await askedHere(open)

  expect((await scopedInbox($, book)).map(item => item.key)).toEqual(open.map(questionKey))
  expect((await noticeableInbox($, book)).noticeable.map(item => item.key)).toEqual(open.map(questionKey))
  await askedHere([])
})

boardTest('a question another session asked for work of a repository whose work items were never read is held as unknown', () => {
  setBoard([MINE], [...CHECKOUTS, checkoutAtPath('/w/other', REPO_B)])
  board.itemsRead.delete(REPO_B)

  expect(owners({ next: 2, open: [questionWith([], { worktree: '/w/app-theirs', work: refOf(OTHER) })] })).toEqual({ question: { work: null, held: 'unknown' } })
})

boardTest('a notice about this session\'s own work is announced while other work is shown, though the shown items do not hold it', async () => {
  const { $ } = fakeEngine({ stored: { scope: { kind: 'item', ...refOf(THEIRS) } } })

  setBoard([MINE, THEIRS], CHECKOUTS)
  board.readyPlans.set(REPO_A, [READY])

  const { all, noticeable } = await noticeableInbox($, { next: 1, open: [] })

  expect(all.map(item => item.kind)).toEqual(['ready'])
  expect(noticeable.map(item => item.kind)).toEqual(['ready'])
  expect(await scopedInbox($, { next: 1, open: [] })).toEqual([])
})

boardTest('a question another session asked for work of a repository that is not open here is held, and one this session asked is not', async () => {
  const open = [questionWith([], { worktree: '/w/elsewhere', work: refOf(OTHER) })]

  setBoard([MINE], CHECKOUTS)

  expect(owners({ next: 2, open })).toEqual({ question: { work: null, held: 'elsewhere' } })
  await askedHere(open)
  expect(owners({ next: 2, open })).toEqual({ question: { work: refOf(MINE), held: undefined } })
  await askedHere([])
})
