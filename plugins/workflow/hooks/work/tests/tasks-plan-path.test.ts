import { expect, test } from 'claude-code/testing'

import { isPlanIn } from '../tasks/plan-path'

test('a plan is the plan.md of a slug under the checkout’s docs/plans', () => {
  expect(isPlanIn('/w/c/docs/plans/s/plan.md', '/w/c')).toBe(true)
  expect(isPlanIn('/w/c/docs/plans/s/other.md', '/w/c')).toBe(false)
  expect(isPlanIn('/w/c/docs/plans/s/t/plan.md', '/w/c')).toBe(false)
  expect(isPlanIn('/w/c/src/docs/plans/s/plan.md', '/w/c')).toBe(false)
})

test('a sibling directory whose name starts with the checkout’s is not inside it', () => {
  expect(isPlanIn('/w/cx/docs/plans/s/plan.md', '/w/c')).toBe(false)
})

test('a plan of another checkout is not inside this one, even when the paths are as long', () => {
  expect(isPlanIn('/w/d/docs/plans/s/plan.md', '/w/c')).toBe(false)
})
