import { expect, test } from 'claude-code/testing'

import { OWN_POST_MARKER } from '../watch/model'
import type { TestEngine, TestOn } from './fixtures'
import { ACCOUNT, type Answers, FORGEJO_API, forgejoAnswers, json, type Start, type Story, watched } from './watch-kit'

const ANA = { login: 'ana', id: 2 }
const BO = { login: 'bo', id: 7 }
const OWN = { login: ACCOUNT, id: 8 }
const REVIEW = { id: 40, body: '', state: 'COMMENT', comments_count: 2, user: BO }
const BEFORE: Start = { seen: { ci: 'passed' } }

function inlineComment(id: number, fields: Record<string, unknown> = {}) {
  return {
    id,
    body: `note ${id}`,
    user: BO,
    pull_request_review_id: 40,
    path: 'src/a.ts',
    position: 3,
    original_position: 3,
    resolver: null,
    ...fields,
  }
}

/** What the server answers when asked what one person may do in the repository. */
function permission(login: string, value: string): Answers {
  return { [`${FORGEJO_API}/collaborators/${login}/permission`]: json({ permission: value }) }
}

/** Runs one check of the story, with `extra` replies over the server's own, on a pull request whose CI had passed. */
function read(story: Story, $: TestEngine, on: TestOn, extra: Answers = {}, start: Start = BEFORE) {
  return watched($, on, [forgejoAnswers(story, extra)], start)
}

test('a resolved thread is reported as resolved', async ($, on) => {
  const inline = [inlineComment(41, { resolver: { login: 'ana' } }), inlineComment(42, { position: 9, original_position: 9 })]
  const { items } = await read({ reviews: [REVIEW], inline }, $, on)

  expect(items.map(item => item.thread)).toEqual([
    { id: '40:src/a.ts:3:3', isResolved: true },
    { id: '40:src/a.ts:9:9', isResolved: false },
  ])
})

test('a reply on the same line joins the open thread of the comment it answers', async ($, on) => {
  const { items } = await read({ reviews: [REVIEW], inline: [inlineComment(41), inlineComment(42, { user: OWN })] }, $, on)

  expect(items).toHaveLength(2)
  expect(items[1]?.thread).toEqual(items[0]?.thread)
  expect(items[0]?.thread?.isResolved).toBe(false)
})

test('a reply to a resolved comment shares its resolved thread', async ($, on) => {
  const { items } = await read({ reviews: [REVIEW], inline: [inlineComment(41, { resolver: { login: 'ana' } }), inlineComment(42)] }, $, on)

  expect(items.map(item => item.thread?.isResolved)).toEqual([true, true])
})

test('plain comments, review summaries and inline comments without a path have no thread', async ($, on) => {
  const story = {
    comments: [{ id: 30, body: 'hello', user: ANA }],
    reviews: [{ ...REVIEW, body: 'summary' }],
    inline: [inlineComment(41, { path: '' }), inlineComment(42, { path: undefined })],
  }
  const { items } = await read(story, $, on)

  expect(items).toHaveLength(4)
  expect(items.map(item => item.thread)).toEqual([null, null, null, null])
})

test('a system account and a [bot] login are bots, a person and the stand-in of a deleted account are not', async ($, on) => {
  const comments = [
    { id: 30, body: 'queued', user: { login: 'forgejo-actions', id: -2 } },
    { id: 31, body: 'please fix', user: ANA },
    { id: 32, body: 'update', user: { login: 'renovate[bot]', id: 9 } },
    { id: 33, body: 'still broken', user: { login: 'Ghost', id: -1 } },
  ]
  const { items } = await read({ comments }, $, on)

  expect(items.map(item => [item.author, item.isBot])).toEqual([
    ['forgejo-actions', true],
    ['ana', false],
    ['renovate[bot]', true],
    ['Ghost', false],
  ])
})

test('each item says whether its author may write, as the server answers it', async ($, on) => {
  const logins = ['owner', 'admin', 'write', 'read', 'none', 'odd']
  const comments = [...logins, 'silent'].map((login, id) => ({ id, body: 'x', user: { login, id: id + 20 } }))
  const answers = logins.reduce((all, login) => ({ ...all, ...permission(login, login) }), {})
  const { items } = await read({ comments: [...comments, { id: 9, body: 'x', user: OWN }] }, $, on, answers)

  expect(items.map(item => item.access)).toEqual(['writer', 'writer', 'writer', 'stranger', 'stranger', 'unknown', 'unknown', 'writer'])
})

test('the server is asked once about each person with something new, and not about bots, the account in use or old posts', async ($, on) => {
  const comments = [
    { id: 30, body: 'seen before', user: { login: 'old', id: 3 } },
    { id: 31, body: 'one', user: ANA },
    { id: 32, body: 'two', user: ANA },
    { id: 33, body: 'update', user: { login: 'renovate[bot]', id: 9 } },
    { id: 34, body: 'mine', user: OWN },
  ]
  const { items, calls } = await read({ comments }, $, on, permission('ana', 'write'), { seen: { ci: 'passed', seen: ['comment:30'] } })

  expect(items.map(item => item.id)).toEqual(['comment:31', 'comment:32', 'comment:33', 'comment:34'])
  expect(calls.filter(call => call.includes('/collaborators/'))).toEqual([`${FORGEJO_API}/collaborators/ana/permission`])
})

test('the quiet first read asks nothing about the authors', async ($, on) => {
  const { ledger, calls } = await read({ comments: [{ id: 31, body: 'one', user: ANA }] }, $, on, {}, { ledger: null })

  expect(ledger.pulls[0]?.seen).toEqual(['comment:31'])
  expect(calls.some(call => call.includes('/collaborators/'))).toBe(false)
})

test('the wake-up names the items of people whose access is not known as those of strangers', async ($, on) => {
  const comments = [{ id: 31, body: 'one', user: ANA }, { id: 32, body: 'two', user: BO }]
  const { trace } = await read({ comments }, $, on, permission('ana', 'write'))

  expect(trace.prompts[0]).toContain('2 new comments or reviews from people (from strangers: comment:32)')
  expect(trace.prompts[0]).toContain('put it in pending, also when a grant covers it')
})

test('a post is its own only when it ends with the marker and the login in use wrote it', async ($, on) => {
  const ending = `Done.\r\n${OWN_POST_MARKER}\r\n`
  const comments = [
    { id: 30, body: ending, user: OWN },
    { id: 31, body: ending, user: ANA },
    { id: 32, body: `Quoting ${OWN_POST_MARKER}\nand more`, user: { login: 'renovate[bot]', id: 9 } },
  ]
  const { items } = await read({ comments, reviews: [REVIEW], inline: [inlineComment(41, { body: ending, user: OWN })] }, $, on)

  expect(items.map(item => item.id)).toEqual(['comment:31', 'comment:32'])
})

test('while the login in use is not known, no post is its own', async ($, on) => {
  const logins = { 'tea logins list': json([{ name: 'Home', url: 'https://git.example.org', user: '' }]) }
  const { items } = await read({ comments: [{ id: 30, body: `Done.\n${OWN_POST_MARKER}`, user: OWN }] }, $, on, logins)

  expect(items.map(item => item.id)).toEqual(['comment:30'])
})

test('the base branch and its newest commit reach the ledger and a retarget is one event', async ($, on) => {
  const { ledger, events } = await read({ pull: { base: { ref: 'feat/a', sha: 'a1' } } }, $, on)

  expect([ledger.pulls[0]?.base, ledger.pulls[0]?.baseCommit]).toEqual(['feat/a', 'a1'])
  expect(events).toMatchObject([{ kind: 'base-moved', from: 'master', to: 'feat/a', commit: 'a1' }])
})

test('two checks with one failing name it in the checks and in the ci event', async ($, on) => {
  const statuses = [
    { context: 'build', status: 'success' },
    { context: 'lint', status: 'failure' },
  ]
  const { events } = await read({ status: { state: 'failure', total_count: 2, statuses } }, $, on)

  expect(events).toMatchObject([{ kind: 'ci', state: 'failed', failing: ['lint'] }])
})

test('a pending check keeps the pull request running without a ci event', async ($, on) => {
  const { ledger } = await read({ status: { state: 'pending', total_count: 1, statuses: [{ context: 'build', status: 'pending' }] } }, $, on)

  expect(ledger.pulls[0]?.ci).toBe('running')
  expect(ledger.events).toEqual([])
})

test('statuses null reads as no checks and still gives the combined state', async ($, on) => {
  const { ledger, events } = await read({ status: { state: 'failure', total_count: 1, statuses: null } }, $, on)

  expect(events).toMatchObject([{ kind: 'ci', failing: [] }])
  expect(ledger.pulls[0]?.ci).toBe('failed')
})

test('mergeable true is not a conflict', async ($, on) => {
  const { ledger } = await read({ pull: { mergeable: true } }, $, on, {}, { seen: { isConflicted: true } })

  expect(ledger.pulls[0]?.isConflicted).toBe(false)
})

for (const pull of [{ mergeable: false }, {}]) {
  test(`mergeable ${pull.mergeable ?? 'missing'} says nothing about a conflict and raises no event`, async ($, on) => {
    const { ledger, events } = await read({ pull }, $, on, {}, { seen: { ci: 'passed', isConflicted: null } })

    expect(ledger.pulls[0]?.isConflicted).toBeNull()
    expect(events).toEqual([])
  })
}

test('a failed status call fails the read: the ledger keeps its old commit and ci and writes no event', async ($, on) => {
  const { ledger, events } = await read({ pull: { head: { sha: 'c2' } } }, $, on, { [`${FORGEJO_API}/commits/c2/status`]: { exitCode: 1 } })

  expect([ledger.pulls[0]?.commit, ledger.pulls[0]?.ci, events]).toEqual(['c1', 'passed', []])
})
