import { expect, test } from 'claude-code/testing'

import type { Ledger, Snapshot } from '../watch/model'
import { emptyLedger, keepOnly, observe, OWN_POST_MARKER, toActivity } from '../watch/model'

const COMMENT = { id: 'comment:1', kind: 'comment', author: 'ana', url: 'u1', excerpt: 'why?' } as const
const REVIEW = { id: 'review:2', kind: 'review', author: 'bo', url: 'u2', excerpt: 'changes_requested' } as const
const START: Snapshot = { state: 'open', commit: 'c1', ci: 'running', updatedAt: '', activity: [COMMENT] }

function started(...numbers: number[]): Ledger {
  return numbers.reduce((ledger, number) => observe(ledger, number, START, 1), emptyLedger(0))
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

test('posts carrying the watcher marker are its own and never count as activity', () => {
  expect(toActivity('comment', 9, 'me', 'u', `Fixed in abc.\n\n${OWN_POST_MARKER}`)).toBeNull()
  expect(toActivity('inline', 9, undefined, undefined, '  please\n rename  ')).toEqual({
    id: 'inline:9',
    kind: 'inline',
    author: 'unknown',
    url: '',
    excerpt: 'please rename',
  })
})
