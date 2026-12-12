import { expect, test } from 'claude-code/testing'

import { CliError } from '../cli'
import { ItemIdError, itemsKey, ItemsUnreadableError } from '../items/registry'
import { reviewsKey } from '../items/review'
import { refusalOf, WorkRefusal } from '../items/tool'
import { ROOT } from './fixtures'
import { begin, changed, planItem, show, SLUG, UPPER, work } from './items-kit'

test('start is refused for a branch or base that is no plain name, a base spelled as the remote has it, and a default branch nobody knows', async ($, on) => {
  const trace = await begin($, on)
  const cases: [Record<string, string>, string][] = [
    [{ branch: '--force' }, '"--force" is not a plain branch name'],
    [{ branch: 'fix/x', base: '-b' }, '"-b" is not a plain branch name'],
    [{ branch: 'fix/x', base: 'origin/main' }, 'write the base origin/main as main'],
    [{ branch: 'origin/trunk' }, 'origin/trunk reads as a ref git keeps itself'],
    [{ branch: 'refs/remotes/origin/trunk' }, 'reads as a ref git keeps itself'],
    [{ branch: 'Master' }, 'Master is a protected branch'],
  ]

  for (const [input, reason] of cases) expect(await work($, 'start', { goal: 'g', ...input })).toContain(reason)

  trace.commands['git symbolic-ref refs/remotes/origin/HEAD'] = { exitCode: 1 }

  for (const base of [{}, { base: 'main' }]) expect(await work($, 'start', { goal: 'g', branch: 'trunk', ...base })).toContain('run `git remote set-head origin --auto`')

  expect(changed(trace.calls)).toEqual([])
})

test('work items a newer version stored refuse every action before anything is made, and stay as they are', async ($, on) => {
  const newer = { version: 2, items: [planItem()] }
  const trace = await begin($, on, { store: { [itemsKey(ROOT)]: newer } })
  const inputs: [string, Record<string, unknown>][] = [
    ['draft', { slug: SLUG }],
    ['ready', {}],
    ['approve', {}],
    ['branch', { branch: UPPER }],
    ['start', { goal: 'g', branch: 'fix/x' }],
  ]

  for (const [action, input] of inputs) {
    const refused = await work($, action, input)

    expect(refused).toContain(`the work items of ${ROOT} are stored in a version or shape`)
    expect(refused).not.toContain('work failed')
  }

  expect(changed(trace.calls)).toEqual([])
  expect(trace.store.get(itemsKey(ROOT))).toEqual(newer)
})

test('shown plans a newer version stored are not overwritten, and an entry that does not read is kept', async ($, on) => {
  const newer = { version: 2, reviews: [] }
  const odd = { slug: 'other', digest: 7 }
  const trace = await begin($, on, { store: { [reviewsKey(ROOT)]: newer } })

  expect(await show($)).toContain('are stored in a version or shape')
  expect(trace.store.get(reviewsKey(ROOT))).toEqual(newer)

  trace.store.set(reviewsKey(ROOT), { version: 1, reviews: [odd] })
  expect(await work($, 'ready')).toContain('is in Needs you')
  expect(trace.store.get(reviewsKey(ROOT))).toMatchObject({ reviews: [odd, { slug: SLUG }] })
})

test('a failure the agent can act on is told on one safe line, and any other one is not taken for a refusal', () => {
  const path = '/w/a\nb\u202e'
  const known = [new WorkRefusal(`${path} is taken`), new CliError('git add', `${path}: denied`), new ItemIdError(`act:${path}`, 'plan:p'), new ItemsUnreadableError(path, 'items')]

  for (const error of known) {
    expect(refusalOf(error)).toContain('/w/a b')
    expect(refusalOf(error)).not.toMatch(/[\n\u202e]/)
  }

  expect(refusalOf(new Error('broken'))).toBeNull()
})
