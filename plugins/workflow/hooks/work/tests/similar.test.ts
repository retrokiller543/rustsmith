import { expect, test } from 'claude-code/testing'

import type { Decision } from '../decisions'
import { jaccard, sameAsBefore, similarDecision, words } from '../findings/similar'

const decision = (overrides: Partial<Decision>): Decision => ({
  key: 'review:GENERAL-18:',
  kind: 'review',
  id: 'GENERAL-18',
  subject: 'src/upload.ts',
  question: 'retry path has no test — decide whether it needs one',
  answer: 'fix it',
  at: '2026-12-10T10:00:00Z',
  ...overrides,
})

test('words are the lowercased letters and digits of three or more characters', () => {
  expect(words('Error from flush() discarded — propagate it with context')).toEqual(
    new Set(['error', 'from', 'flush', 'discarded', 'propagate', 'with', 'context']),
  )
  expect(words('Ünïcode café OK')).toEqual(new Set(['ünïcode', 'café']))
  expect(words('')).toEqual(new Set())
})

test('jaccard is the shared share of the union, and 0 when both sets are empty', () => {
  expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBe(1 / 3)
  expect(jaccard(new Set(), new Set())).toBe(0)
  expect(jaccard(new Set(['a', 'b']), new Set(['a', 'b']))).toBe(1)
})

test('a past decision on the same rule with the same question is returned', () => {
  const past = [decision({ answer: 'ignore' })]

  expect(similarDecision('GENERAL-18', 'new retry path has no test — decide whether it needs one', past)).toBe(past[0])
})

test('a past decision on another rule ID or of another kind is never matched', () => {
  const same = 'new retry path has no test — decide whether it needs one'
  const past = [
    decision({ id: 'GENERAL-17' }),
    decision({ kind: 'gate', id: 'GENERAL-18' }),
  ]

  expect(similarDecision('GENERAL-18', same, past)).toBe(null)
})

test('a past decision below the threshold is not matched', () => {
  const past = [decision({ question: 'new retry path has no test' })]

  expect(similarDecision('GENERAL-18', 'upload loop has no test', past)).toBe(null)
})

test('a past decision at exactly the threshold is matched', () => {
  const past = [decision({ question: 'alpha beta gamma delta' })]

  expect(similarDecision('GENERAL-18', 'alpha beta', past)).toBe(past[0])
})

test('equally similar past decisions go to the later one', () => {
  const past = [decision({ answer: 'ignore' }), decision({ answer: 'fix it' })]

  expect(similarDecision('GENERAL-18', 'retry path has no test', past)?.answer).toBe('fix it')
})

test('the most similar past decision wins over an earlier less similar one', () => {
  const exact = decision({ question: 'alpha beta gamma delta eta', answer: 'exact' })
  const less = decision({ question: 'alpha beta gamma delta zeta theta', answer: 'less' })

  expect(similarDecision('GENERAL-18', 'alpha beta gamma delta eta', [exact, less])).toBe(exact)
})

test('a same-as-before shorthand is prefixed once', () => {
  expect(sameAsBefore('ignore')).toBe('Same as before: ignore')
  expect(sameAsBefore('Same as before: ignore')).toBe('Same as before: ignore')
})
