import { expect, test } from 'claude-code/testing'

import type { ActItem, PlanItem } from '../items/model'
import { itemsKey } from '../items/registry'
import { ROOT } from './fixtures'
import { answer, begin, BOTTOM, changed, COPY, DRAFT, FOLDER, keptItems, PLAN, planItem, registered, show, SLUG, unset, UPPER, work } from './items-kit'

const THEIRS = "is the branch of another session's work"

/** An act of another session on a branch. */
function theirAct(name: string): ActItem {
  return { kind: 'act', session: 's2', goal: 'theirs', issues: [], base: 'main', branch: { name, tasks: [], worktree: FOLDER, pull: null }, handedOffAt: null }
}

/** An approved plan of another session on this plan's branches. */
const THEIR_PLAN = planItem({ slug: 'theirs', session: 's2', draft: `${ROOT}/.tasks/drafts/theirs/plan.md` })

test('ready is refused for a draft that names a branch of another plan or of another session', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([theirAct(UPPER)], null) })

  expect(await show($)).toContain(`${UPPER} ${THEIRS}`)
  trace.store.set(itemsKey(ROOT), { version: 1, items: [planItem({ approved: null, stacks: [] }), THEIR_PLAN] })
  expect(await work($, 'ready')).toContain(`${BOTTOM} is a branch of the plan theirs`)
})

test('a branch another session took while the person was reading is refused at the approval, with nothing approved or made', async ($, on) => {
  const trace = await begin($, on)

  await show($)
  await answer($, 0)

  for (const [other, reason] of [[theirAct(UPPER), `${UPPER} ${THEIRS}`], [THEIR_PLAN, `${BOTTOM} is a branch of the plan theirs`]] as const) {
    trace.store.set(itemsKey(ROOT), { version: 1, items: [planItem({ approved: null, stacks: [] }), other] })
    expect(await work($, 'approve')).toContain(reason)
    expect(registered(trace)).toMatchObject([{ approved: null }, other])
  }

  expect(changed(trace.calls)).toEqual([])
})

test('a branch another session takes at the very moment of the approval is refused too', async ($, on) => {
  const raced = { key: 'none', value: {} as unknown }
  const trace = await begin($, on, { racedStore: raced })

  await show($)
  await answer($, 0)
  raced.value = { version: 1, items: [planItem({ approved: null, stacks: [] }), theirAct(BOTTOM)] }
  raced.key = itemsKey(ROOT)
  expect(await work($, 'approve')).toContain(`${BOTTOM} ${THEIRS}`)
  expect(registered(trace)).toMatchObject([{ approved: null }, { session: 's2' }])
  expect(changed(trace.calls)).toEqual([])
})

test('the worktree of an approved plan is not made on a branch another session holds, by approve or by branch', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([unset(), theirAct(BOTTOM)]) })

  expect(await work($, 'approve')).toContain(`${BOTTOM} ${THEIRS}`)
  trace.store.set(itemsKey(ROOT), { version: 1, items: [planItem(), theirAct(UPPER)] })
  expect(await work($, 'branch', { branch: UPPER })).toContain(`${UPPER} ${THEIRS}`)
  expect(registered(trace)).toMatchObject([{ kind: 'plan' }, { session: 's2' }])
  expect(changed(trace.calls)).toEqual([])
})

test("recording a plan's worktree leaves the act of another session that came in between", async ($, on) => {
  const takeIt = { now: () => {} }
  const adding = {
    get stdout() {
      takeIt.now()

      return ''
    },
  }
  const trace = await begin($, on, { commands: { 'git worktree add': adding }, store: keptItems([planItem()]) })

  takeIt.now = () => trace.store.set(itemsKey(ROOT), { version: 1, items: [planItem(), theirAct(UPPER)] })
  await work($, 'branch', { branch: UPPER })
  expect(registered(trace)).toContainEqual(theirAct(UPPER))
})

test('two sessions that start on one branch at once leave it to the one that registered first', async ($, on) => {
  const raced = { key: itemsKey(ROOT), value: { version: 1, items: [theirAct('fix/x')] } }
  const trace = await begin($, on, { racedStore: raced })

  expect(await work($, 'start', { goal: 'mine', branch: 'fix/x' })).toContain(`fix/x ${THEIRS}`)
  expect(registered(trace)).toEqual([theirAct('fix/x')])
})

test('a second plan may start once the first is ticked in the base checkout, or its worktrees are all gone', async ($, on) => {
  const base = `${ROOT}/docs/plans/${SLUG}/plan.md`
  const done = PLAN.replace('[ ] **T1', '[x] **T1').replace('[ ] **T2', '[x] **T2')
  const trace = await begin($, on, { dirs: { [FOLDER]: [] }, files: { [COPY]: PLAN }, store: keptItems([planItem()]) })

  expect(await work($, 'draft', { slug: 'next' })).toContain('still works on the plan')
  trace.files.set(base, done)
  expect(await work($, 'draft', { slug: 'next' })).toContain('Registered next')
})

test('a plan whose worktrees are gone no longer blocks, and one that is approved but not set up still does', async ($, on) => {
  const trace = await begin($, on, { store: keptItems([unset()]) })

  expect(await work($, 'draft', { slug: 'next' })).toContain('still works on the plan')
  trace.store.set(itemsKey(ROOT), { version: 1, items: [planItem()] })
  expect(trace.files.has(DRAFT)).toBe(true)
  expect(await work($, 'draft', { slug: 'next' })).toContain('Registered next')
})
