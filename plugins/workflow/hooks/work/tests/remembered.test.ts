import { expect, test } from 'claude-code/testing'

import type { Decision, RememberedDecision } from '../decisions'
import { mergeRemembered, parseRemembered, YOLO_ANSWER } from '../decisions'

const decision = (key: string, answer: string, id = 'GENERAL-18'): Decision => ({
  key,
  kind: 'review',
  id,
  subject: 'src/sync.rs',
  question: 'retry path has no test — decide whether it needs one',
  answer,
  at: '2026-12-10T09:00:00.000Z',
})

const remembered = (key: string, answer: string, branch: string | null): RememberedDecision => ({ ...decision(key, answer), branch })

test('a stored entry is read with its branch, or with none when it has no string branch, and an invalid entry is left out', () => {
  const stored = {
    version: 1,
    decisions: [
      { ...decision('review:GENERAL-18:src/sync.rs', 'ignore'), branch: 'feat/7-sync' },
      decision('review:GENERAL-18:src/tz.rs', 'fix it'),
      { key: 1 },
    ],
  }

  expect(parseRemembered(stored).map(entry => [entry.key, entry.branch])).toEqual([
    ['review:GENERAL-18:src/sync.rs', 'feat/7-sync'],
    ['review:GENERAL-18:src/tz.rs', null],
  ])
})

test('a store value of another version, or none at all, reads as no decisions', () => {
  expect(parseRemembered({ version: 2, decisions: [decision('review:GENERAL-18:src/sync.rs', 'ignore')] })).toEqual([])
  expect(parseRemembered(undefined)).toEqual([])
})

test('a newer answer to the same rule on the same branch replaces the older one and comes last', () => {
  const old = [remembered('review:GENERAL-18:src/a.rs', 'ignore', 'feat/7-sync'), remembered('review:GENERAL-17:src/b.rs', 'fix it', 'feat/7-sync')]
  const added = [{ ...decision('review:GENERAL-18:src/a.rs', 'fix it'), branch: 'feat/7-sync' }]

  expect(mergeRemembered(old, added)).toEqual([remembered('review:GENERAL-17:src/b.rs', 'fix it', 'feat/7-sync'), added[0]])
})

test('the same rule and file on another branch keeps its own answer', () => {
  const old = [remembered('review:GENERAL-18:src/a.rs', 'ignore', 'feat/7-sync')]
  const added = [{ ...decision('review:GENERAL-18:src/a.rs', 'fix it'), branch: 'feat/42-tz' }]

  expect(mergeRemembered(old, added)).toEqual([...old, added[0]])
})

test('an answer left to the agent by YOLO is not kept', () => {
  const added = [{ ...decision('review:GENERAL-18:src/a.rs', YOLO_ANSWER), branch: 'feat/7-sync' }]

  expect(mergeRemembered([], added)).toEqual([])
})

test('the newest 500 decisions are kept, so the oldest one goes when a 501st is added', () => {
  const old = Array.from({ length: 500 }, (_, index) => remembered(`review:GENERAL-18:src/file${index}.rs`, 'ignore', 'feat/7-sync'))
  const added = [{ ...decision('review:GENERAL-18:src/new.rs', 'fix it'), branch: 'feat/7-sync' }]
  const merged = mergeRemembered(old, added)

  expect(merged).toHaveLength(500)
  expect(merged.some(entry => entry.key === 'review:GENERAL-18:src/file0.rs')).toBe(false)
  expect(merged.at(-1)).toEqual(added[0])
})
