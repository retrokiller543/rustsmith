import { expect, test } from 'claude-code/testing'

import type { Activity, DoneItem, Ledger, Snapshot } from '../watch/model'
import { upgradeLedger } from '../watch/files'
import { countOpenBotThreads, doneKey, emptyLedger, isOwnPost, keepOnly, observe, OWN_POST_MARKER, toActivity } from '../watch/model'

const BY_WRITER = { isBot: false, access: 'writer', thread: null } as const
const COMMENT = { id: 'comment:1', kind: 'comment', author: 'ana', url: 'u1', excerpt: 'why?', ...BY_WRITER } as const
const REVIEW = { id: 'review:2', kind: 'review', author: 'bo', url: 'u2', excerpt: 'changes_requested', ...BY_WRITER } as const
const BOT = { isBot: true, access: 'stranger', thread: { id: 'thread:3', isResolved: false } } as const
const BOT_THREAD = { id: 'T1', isResolved: false }
const START: Snapshot = {
  state: 'open',
  commit: 'c1',
  ci: 'running',
  checks: [],
  isConflicted: null,
  base: '',
  baseCommit: '',
  updatedAt: '',
  activity: [COMMENT],
}

function started(...numbers: number[]): Ledger {
  return numbers.reduce((ledger, number) => observe(ledger, number, START, 1), emptyLedger(0))
}

/** A read on which CI and the named checks failed. */
function failed(...names: string[]): Snapshot {
  return { ...START, ci: 'failed', checks: names.map(name => ({ name, state: 'failed' })) }
}

/** The failing checks each CI event names, in order. */
function named(ledger: Ledger): string[][] {
  return ledger.events.flatMap(event => (event.kind === 'ci' ? [event.failing] : []))
}

/** Folds the reads into a ledger one after the other, each a moment later. */
function reading(ledger: Ledger, ...reads: Snapshot[]): Ledger {
  return reads.reduce((current, read, index) => observe(current, 12, read, index + 2), ledger)
}

function inlinePost(id: number, thread: typeof BOT_THREAD | null, isBot: boolean): Activity {
  return { ...COMMENT, id: `inline:${id}`, kind: 'inline', isBot, thread }
}

test('the first read of each pull request records what already exists without raising events', () => {
  const ledger = started(12, 14)

  expect(ledger.pulls.map(pull => [pull.number, pull.seen])).toEqual([
    [12, ['comment:1']],
    [14, ['comment:1']],
  ])
  expect(ledger.seq).toBe(0)
  expect(ledger.events).toEqual([])
})

test('new activity, a red pipeline and a merge each become one numbered event', () => {
  const first = observe(started(12), 12, { ...START, ci: 'failed', activity: [COMMENT, REVIEW] }, 2)
  const second = observe(first, 12, { ...START, state: 'merged', ci: 'failed', activity: [COMMENT, REVIEW] }, 3)

  expect(first.events.map(event => [event.seq, event.kind])).toEqual([
    [1, 'activity'],
    [2, 'ci'],
  ])
  expect(second.events.at(-1)).toEqual({ kind: 'ended', state: 'merged', commit: 'c1', number: 12, seq: 3, at: 3 })
  expect(second.pulls[0]?.seen).toEqual(['comment:1', 'review:2'])
})

test('events of several pull requests share one sequence and name their pull request', () => {
  const ledger = started(12, 14)
  const red = observe(ledger, 14, { ...START, ci: 'failed' }, 2)
  const merged = observe(red, 12, { ...START, state: 'merged' }, 3)

  expect(merged.events.map(event => [event.seq, event.number, event.kind])).toEqual([
    [1, 14, 'ci'],
    [2, 12, 'ended'],
  ])
})

test('CI raises an event when it fails or recovers, not while it runs or stays green', () => {
  const failed = observe(started(12), 12, { ...START, ci: 'failed' }, 2)
  const rerun = observe(failed, 12, { ...START, commit: 'c2', ci: 'running' }, 3)
  const green = observe(rerun, 12, { ...START, commit: 'c2', ci: 'passed' }, 4)
  const recovered = observe(failed, 12, { ...START, ci: 'passed' }, 5)

  expect(rerun.seq).toBe(failed.seq)
  expect(green.seq).toBe(rerun.seq)
  expect(recovered.events.at(-1)?.kind).toBe('ci')
})

test('a read of the head alone keeps what was seen and still reports CI and merges', () => {
  const ledger = observe(started(12), 12, { ...START, ci: 'failed', activity: null }, 2)
  const merged = observe(ledger, 12, { ...START, state: 'merged', activity: null }, 3)

  expect(merged.pulls[0]?.seen).toEqual(['comment:1'])
  expect(merged.pulls[0]?.readAt).toBe(1)
  expect(merged.events.map(event => event.kind)).toEqual(['ci', 'ended'])
})

test('a new ledger numbers above what was handled, and a dropped pull request takes its events along', () => {
  const ledger = observe(observe(emptyLedger(7), 12, START, 1), 12, { ...START, ci: 'failed' }, 2)
  const both = observe(observe(started(12, 14), 14, { ...START, ci: 'failed' }, 2), 12, { ...START, ci: 'failed' }, 3)
  const kept = keepOnly(both, [12])

  expect(ledger.events.map(event => event.seq)).toEqual([8])
  expect(kept.pulls.map(pull => pull.number)).toEqual([12])
  expect(kept.events.map(event => event.number)).toEqual([12])
  expect(keepOnly(kept, [12, 14])).toBe(kept)
})

test('a post is its own only with the marker as its last line and by the account in use', () => {
  const own = `Fixed in abc.\n\n${OWN_POST_MARKER}`

  expect(isOwnPost('me', own, 'me')).toBe(true)
  expect(isOwnPost('Me', `${own}  \r\n\r\n`, 'me')).toBe(true)
  expect(isOwnPost('ana', own, 'me')).toBe(false)
  expect(isOwnPost('me', own, null)).toBe(false)
  expect(isOwnPost(undefined, own, 'me')).toBe(false)
  expect(isOwnPost('', own, '')).toBe(false)
  expect(isOwnPost('me', `${own}\nOne more thing.`, 'me')).toBe(false)
  expect(isOwnPost('me', `It ends with ${OWN_POST_MARKER}`, 'me')).toBe(false)
  expect(isOwnPost('me', null, 'me')).toBe(false)
})

test('a post with nothing known about its author is by an unknown person who may be a stranger', () => {
  expect(toActivity('inline', 9, undefined, undefined, '  please\n rename  ')).toEqual({
    id: 'inline:9',
    kind: 'inline',
    author: 'unknown',
    url: '',
    excerpt: 'please rename',
    isBot: false,
    access: 'unknown',
    thread: null,
  })
})

test('the author, link and excerpt of a post reach the events without what is not seen', () => {
  const item = toActivity('comment', 9, 'a\u{202e}na', 'javascript:alert(1)', 'x\x1b[0m\u{200b}y <!-- hidden --> z')

  expect(item).toMatchObject({ author: 'ana', url: '', excerpt: 'x[0my z' })
})

test('activity keeps whether a bot wrote it, whether its author may write and which thread it sits in', () => {
  const item = toActivity('inline', 3, 'ci-bot', 'https://x/3', 'nit', BOT)
  const raised = observe(started(12), 12, { ...START, activity: [COMMENT, item] }, 2)
  const event = raised.events.at(-1)

  expect(event?.kind === 'activity' ? event.items : []).toEqual([{ id: 'inline:3', kind: 'inline', author: 'ci-bot', url: 'https://x/3', excerpt: 'nit', ...BOT }])
})

test('a pull request that ended says that and its new comments, but nothing of its CI, conflict or base', () => {
  const before = observe(emptyLedger(0), 12, { ...START, base: 'feat/a', baseCommit: 'a1', isConflicted: false }, 1)
  const merged: Snapshot = { ...failed('build'), state: 'merged', base: 'master', baseCommit: 'm1', isConflicted: true, activity: [COMMENT, REVIEW] }
  const ended = reading(before, merged, merged)
  const late = reading(ended, { ...merged, baseCommit: 'm2', activity: [COMMENT, REVIEW, { ...COMMENT, id: 'comment:3' }] })

  expect(ended.events).toMatchObject([{ kind: 'activity', items: [REVIEW] }, { kind: 'ended', state: 'merged' }])
  expect(late.events.map(event => event.kind)).toEqual(['activity', 'ended', 'activity'])
})

test('after a retarget the commit of the old base is not taken for one of the new base', () => {
  const before = observe(emptyLedger(0), 12, { ...START, base: 'feat/a', baseCommit: 'a1' }, 1)
  const retargeted = observe(before, 12, { ...START, base: 'feat/b', baseCommit: '' }, 2, ['feat/b'])
  const read = observe(retargeted, 12, { ...START, base: 'feat/b', baseCommit: 'b1' }, 3, ['feat/b'])

  expect(read.events).toMatchObject([{ kind: 'base-moved', from: 'feat/a', to: 'feat/b' }])
  expect(read.pulls[0]?.baseCommit).toBe('b1')
})

test('a check that fails later on a commit that already failed is named once, alone', () => {
  const ledger = reading(started(12), failed('build'), failed('build'), failed('build', 'lint'), failed('lint'), failed('build', 'lint'))

  expect(named(ledger)).toEqual([['build'], ['lint']])
})

test('a new commit or a passed CI starts the failing checks over', () => {
  const red = reading(started(12), failed('build'))
  const pushed = reading(red, { ...failed('build'), commit: 'c2' })
  const again = reading(red, { ...START, ci: 'passed' }, failed('build'))

  expect(named(pushed)).toEqual([['build'], ['build']])
  expect(named(again)).toEqual([['build'], [], ['build']])
})

test('the failing checks of a first read are known and not announced, a later one is', () => {
  const ledger = observe(emptyLedger(0), 12, failed('build'), 1)

  expect(named(reading(ledger, failed('build'), failed('build', 'lint')))).toEqual([['lint']])
})

test('entries of done work differ by their summary alone', () => {
  const done: DoneItem = { number: 12, kind: 'fix', summary: 'rename', url: null, at: '' }

  expect(doneKey(done)).toBe(doneKey({ ...done }))
  expect(doneKey(done)).not.toBe(doneKey({ ...done, summary: 'move' }))
})

test('a failed CI event names the failing checks', () => {
  const checks = [
    { name: 'lint', state: 'passed' },
    { name: 'build', state: 'failed' },
    { name: 'test', state: 'failed' },
  ] as const
  const ledger = observe(started(12), 12, { ...START, ci: 'failed', checks: [...checks] }, 2)

  expect(ledger.events).toEqual([{ kind: 'ci', state: 'failed', commit: 'c1', failing: ['build', 'test'], number: 12, seq: 1, at: 2 }])
})

test('a conflict is announced once, not on every poll', () => {
  const first = observe(started(12), 12, { ...START, isConflicted: false }, 2)
  const conflicted = observe(first, 12, { ...START, isConflicted: true }, 3)
  const again = observe(conflicted, 12, { ...START, isConflicted: true }, 4)

  expect(conflicted.events).toEqual([{ kind: 'conflict', commit: 'c1', number: 12, seq: 1, at: 3 }])
  expect(again.events).toEqual(conflicted.events)
})

test('a conflict the forge does not report neither raises nor ends one', () => {
  const clean = observe(started(12), 12, { ...START, isConflicted: false }, 2)
  const unknown = observe(clean, 12, { ...START, isConflicted: null }, 3)
  const conflicted = observe(clean, 12, { ...START, isConflicted: true }, 3)
  const silent = observe(conflicted, 12, { ...START, isConflicted: null }, 4)
  const still = observe(silent, 12, { ...START, isConflicted: true }, 5)

  expect(unknown.events).toEqual([])
  expect(silent.pulls[0]?.isConflicted).toBe(true)
  expect(still.events.map(event => event.kind)).toEqual(['conflict'])
})

test('a conflict that is reported after an unknown still counts, and one that returns is new', () => {
  const unknown = observe(started(12), 12, START, 2)
  const first = observe(unknown, 12, { ...START, isConflicted: true }, 3)
  const gone = observe(first, 12, { ...START, isConflicted: false }, 4)
  const back = observe(gone, 12, { ...START, isConflicted: true }, 5)

  expect(first.events.map(event => event.kind)).toEqual(['conflict'])
  expect(gone.events).toEqual(first.events)
  expect(back.events.map(event => [event.seq, event.kind])).toEqual([
    [1, 'conflict'],
    [2, 'conflict'],
  ])
})

test('the first read of a conflicted pull request is a quiet baseline', () => {
  const ledger = observe(emptyLedger(0), 12, { ...START, isConflicted: true }, 1)

  expect(ledger.events).toEqual([])
})

test('a retarget is one event, also when the base commit changes with it', () => {
  const stacked = observe(emptyLedger(0), 12, { ...START, base: 'feat/a', baseCommit: 'b1' }, 1)
  const retargeted = observe(stacked, 12, { ...START, base: 'master', baseCommit: 'm1' }, 2)
  const same = observe(retargeted, 12, { ...START, base: 'master', baseCommit: 'm1' }, 3)

  expect(retargeted.events).toEqual([{ kind: 'base-moved', from: 'feat/a', to: 'master', commit: 'm1', number: 12, seq: 1, at: 2 }])
  expect(same.events).toEqual(retargeted.events)
})

test('new commits on the branch of another watched pull request are one event, on any other base none', () => {
  const stacked = observe(emptyLedger(0), 12, { ...START, base: 'feat/a', baseCommit: 'b1' }, 1)
  const onWatched = observe(stacked, 12, { ...START, base: 'feat/a', baseCommit: 'b2' }, 2, ['feat/a', 'feat/b'])
  const onOther = observe(stacked, 12, { ...START, base: 'feat/a', baseCommit: 'b2' }, 2, ['feat/b'])
  const unsaid = observe(onWatched, 12, { ...START, base: '', baseCommit: '' }, 3, ['feat/a'])

  expect(onWatched.events).toEqual([{ kind: 'base-moved', from: 'feat/a', to: 'feat/a', commit: 'b2', number: 12, seq: 1, at: 2 }])
  expect(onOther.events).toEqual([])
  expect(unsaid.events).toEqual(onWatched.events)
  expect(unsaid.pulls[0]?.baseCommit).toBe('b2')
})

test('a ledger from before these fields still reads, and only a pull request really in conflict raises one event', () => {
  const old = JSON.parse(
    JSON.stringify({
      seq: 4,
      wokeThrough: 4,
      pulls: [{ number: 12, seen: ['comment:1'], state: 'open', ci: 'failed', commit: 'c1', updatedAt: '', checkedAt: 0, readAt: 0 }],
      events: [
        { kind: 'activity', items: [{ id: 'comment:1', kind: 'comment', author: 'ana', url: 'u1', excerpt: 'x' }], number: 12, seq: 3, at: 0 },
        { kind: 'ci', state: 'failed', commit: 'c1', number: 12, seq: 4, at: 0 },
      ],
    }),
  )
  const ledger = upgradeLedger(old)
  const quiet = observe(ledger, 12, { ...START, ci: 'failed', base: 'master', baseCommit: 'm1', isConflicted: false }, 5, ['master'])
  const conflicted = observe(ledger, 12, { ...START, ci: 'failed', base: 'master', baseCommit: 'm1', isConflicted: true }, 5, ['master'])

  expect(ledger.pulls[0]).toMatchObject({ failing: null, isConflicted: null, base: '', baseCommit: '', openBotThreads: null })
  expect(ledger.events[0]).toMatchObject({ items: [{ isBot: false, access: 'unknown', thread: null }] })
  expect(ledger.events[1]).toMatchObject({ failing: [] })
  expect(quiet.events).toEqual(ledger.events)
  expect(conflicted.events.slice(ledger.events.length).map(event => [event.seq, event.kind])).toEqual([[5, 'conflict']])
})

test('a ledger that does not say which checks failed learns them quietly, and names the next one', () => {
  const red = reading(started(12), failed('build'))
  const old = { ...red, events: [], pulls: red.pulls.map(pull => ({ ...pull, failing: null })) }
  const ledger = reading(old, failed('build', 'lint'), failed('build', 'lint', 'test'))

  expect(named(ledger)).toEqual([['test']])
})

test('the unresolved threads a bot started are counted by who wrote the first comment', () => {
  const activity = [
    inlinePost(21, BOT_THREAD, false),
    inlinePost(20, BOT_THREAD, true),
    inlinePost(30, { id: 'T2', isResolved: true }, true),
    inlinePost(40, { id: 'T3', isResolved: false }, false),
    inlinePost(41, { id: 'T3', isResolved: false }, true),
    inlinePost(50, null, true),
  ]

  expect(countOpenBotThreads(activity)).toBe(1)
  expect(countOpenBotThreads([])).toBe(0)
})

test('the count of bot threads is null until activity is read, and a read without activity keeps it', () => {
  const none = observe(emptyLedger(0), 12, { ...START, activity: null }, 1)
  const read = observe(none, 12, { ...START, activity: [inlinePost(20, BOT_THREAD, true)] }, 2)
  const quiet = observe(read, 12, { ...START, activity: null }, 3)

  expect(none.pulls[0]?.openBotThreads).toBeNull()
  expect(read.pulls[0]?.openBotThreads).toBe(1)
  expect(quiet.pulls[0]?.openBotThreads).toBe(1)
})
