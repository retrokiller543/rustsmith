import type { EngineInterface } from 'claude-code'
import { expect } from 'claude-code/testing'

import type { QuestionBook } from '../../../types'
import { collectInbox } from '../inbox/collect'
import type { Consent } from '../items/model'
import { inScope, noticeableInbox, scopedInbox } from '../scope/inbox'
import { AUTO } from '../scope/model'
import { board } from '../state'
import type { PendingItem, PullView } from '../watch/model'
import { fakeEngine } from './engine-kit'
import { questionWith } from './questions-kit'
import { boardTest, checkoutAtPath, planIn, REPO_A, refTo, setBoard } from './scope-kit'

const MINE = planIn('mine', '/w/app-mine')
const THEIRS = planIn('theirs', '/w/app-theirs', REPO_A, false)
const HANDED = { ...MINE, item: { ...MINE.item, handedOffAt: 'then', handoff: 'done' } }
const CHECKOUTS = [checkoutAtPath('/w/app-mine', REPO_A, 'feat/mine'), checkoutAtPath('/w/app-theirs', REPO_A, 'feat/theirs')]
const BOOK = { next: 2, open: [questionWith([], { worktree: '/w/app-theirs' })] }
const READY = { repo: REPO_A, slug: 'mine', digest: 'd', title: 'Mine', detail: '', text: '' }
const CONSENT: Consent = { repo: REPO_A, kind: 'take-over', id: 'plan:theirs', approvedAt: null, owner: 's2', asker: 's1', title: 'Take it', detail: '', askedAt: 'then' }
const PENDING: PendingItem = { number: 7, id: null, kind: 'reply', summary: 'yes', draft: null, files: [], digest: 'x' }
const PULL = { number: 7, branch: 'feat/theirs' } as PullView

/** The work each item of the inbox belongs to and why it is held, by kind. */
function owners(book: QuestionBook = { next: 1, open: [] }) {
  return Object.fromEntries(collectInbox(book).map(item => [item.kind, { work: item.work, held: item.held }]))
}

boardTest('a ready draft, a consent and a handed over notice belong to the work they name', () => {
  setBoard([HANDED, THEIRS])
  board.readyPlans.set(REPO_A, [READY])
  board.consents.set(REPO_A, [CONSENT])

  expect(owners()).toEqual({
    ready: { work: refTo(MINE), held: undefined },
    consent: { work: refTo(THEIRS), held: undefined },
    handoff: { work: refTo(MINE), held: undefined },
  })
})

boardTest('a question belongs to the work that holds its worktree, and is held when another session holds it', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)

  expect(owners(BOOK)).toEqual({ question: { work: refTo(THEIRS), held: 'elsewhere' } })
})

boardTest('a question without a worktree of any work belongs to the work its Work line names', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)

  expect(owners({ next: 2, open: [questionWith([], { worktree: '/w/elsewhere', work: refTo(MINE) })] })).toEqual({ question: { work: refTo(MINE), held: undefined } })
})

boardTest('a question of work that is no longer registered belongs to none, and a pending reply belongs to the work of its pull request\'s branch without being held', () => {
  setBoard([THEIRS], CHECKOUTS)
  board.watch = { pulls: [PULL], pending: 1, items: [PENDING], done: [], problems: [] }

  expect(owners({ next: 2, open: [questionWith([], { worktree: '/w/elsewhere', work: refTo(MINE) })] })).toEqual({
    question: { work: null, held: undefined },
    approval: { work: refTo(THEIRS), held: undefined },
  })
})

boardTest('the items shown are those of the attached work, and without attached work those of none', () => {
  setBoard([MINE, THEIRS], CHECKOUTS)
  board.watch = { pulls: [PULL], pending: 1, items: [PENDING], done: [], problems: [] }

  const items = collectInbox(BOOK)

  expect(inScope(items, AUTO).map(item => item.kind)).toEqual([])
  expect(inScope(items, { kind: 'item', ...refTo(THEIRS) }).map(item => item.kind)).toEqual(['question', 'approval'])
  expect(inScope(items, { kind: 'none' }).map(item => item.kind)).toEqual([])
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
