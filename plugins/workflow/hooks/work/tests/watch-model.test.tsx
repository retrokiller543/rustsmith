import { expect, test } from 'claude-code/testing'

import type { Snapshot } from '../watch/model'
import { advance, baseline, OWN_POST_MARKER, toActivity } from '../watch/model'

const COMMENT = { id: 'comment:1', kind: 'comment', author: 'ana', url: 'u1', excerpt: 'why?' } as const
const REVIEW = { id: 'review:2', kind: 'review', author: 'bo', url: 'u2', excerpt: 'changes_requested' } as const
const START: Snapshot = { state: 'open', commit: 'c1', ci: 'running', activity: [COMMENT] }

test('the first read records what already exists without raising events', () => {
  const ledger = baseline(12, START, 1)

  expect(ledger.seen).toEqual(['comment:1'])
  expect(ledger.seq).toBe(0)
  expect(ledger.events).toEqual([])
})

test('new activity, a red pipeline and a merge each become one numbered event', () => {
  const first = advance(baseline(12, START, 1), { ...START, ci: 'failed', activity: [COMMENT, REVIEW] }, 2)
  const second = advance(first, { ...START, state: 'merged', ci: 'failed', activity: [COMMENT, REVIEW] }, 3)

  expect(first.events.map(event => [event.seq, event.kind])).toEqual([
    [1, 'activity'],
    [2, 'ci'],
  ])
  expect(second.events.at(-1)).toEqual({ kind: 'ended', state: 'merged', commit: 'c1', seq: 3, at: 3 })
  expect(second.seen).toEqual(['comment:1', 'review:2'])
})

test('CI raises an event when it fails or recovers, not while it runs or stays green', () => {
  const failed = advance(baseline(12, START, 1), { ...START, ci: 'failed' }, 2)
  const rerun = advance(failed, { ...START, commit: 'c2', ci: 'running' }, 3)
  const green = advance(rerun, { ...START, commit: 'c2', ci: 'passed' }, 4)
  const recovered = advance(failed, { ...START, ci: 'passed' }, 5)

  expect(rerun.seq).toBe(failed.seq)
  expect(green.seq).toBe(rerun.seq)
  expect(recovered.events.at(-1)?.kind).toBe('ci')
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
