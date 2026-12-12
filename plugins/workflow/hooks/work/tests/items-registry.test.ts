import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { ActItem, PlanItem } from '../items/model'
import { itemId, withBranch } from '../items/model'
import { changeItem, endItem, everyItem, ItemIdError, itemsIn, itemsKey, ItemsUnreadableError, moveItem, planOf } from '../items/registry'
import { versionedStore } from './fixtures'

const ROOT = '/work/app'

/** The engine's store over a shared versioned store, with `rival` written first the number of times it says, as another session would. */
function fakeStore(initial: Record<string, unknown> = {}, rival?: { key: string; value: unknown; times: number }) {
  const kept = versionedStore(initial, rival)
  const store = {
    get: async (key: string, options?: { isVersioned?: boolean }) => {
      const read = kept.read(key, options?.isVersioned === true)

      return options?.isVersioned === true ? read : read.value
    },
    set: async (key: string, value: unknown, options?: { ifVersion?: number }) => kept.write(key, value, options?.ifVersion),
  }

  return { $: { store } as unknown as EngineInterface, values: kept.values }
}

const plan = (session: string, slug: string): PlanItem => ({
  kind: 'plan',
  session,
  slug,
  draft: `${ROOT}/.tasks/drafts/${slug}/plan.md`,
  issues: ['#42'],
  stacks: [{ name: 'main', base: 'master', branches: [{ name: `feat/${slug}`, tasks: ['T1'], worktree: null, pull: null }] }],
  approved: null,
  handedOffAt: null,
})

const act: ActItem = {
  kind: 'act',
  session: 's2',
  goal: 'fix the timezone',
  issues: [],
  base: 'master',
  branch: { name: 'fix/tz', tasks: [], worktree: null, pull: null },
  handedOffAt: null,
}

test('two sessions each register an item, and both are listed', async () => {
  const { $ } = fakeStore()

  await changeItem($, ROOT, itemId(plan('s1', 'a')), () => plan('s1', 'a'))
  await changeItem($, ROOT, itemId(act), () => act)

  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['plan:a', 'act:fix/tz'])
  expect((await planOf($, ROOT, 's1'))?.slug).toBe('a')
  expect(await planOf($, ROOT, 's2')).toBeNull()
})

test('every item is answered only when each entry reads, while a view leaves out the one that does not', async () => {
  const whole = { version: 1, items: [plan('s1', 'a'), act] }
  const { $ } = fakeStore({ [itemsKey(ROOT)]: whole })
  const { $: newer } = fakeStore({ [itemsKey(ROOT)]: { ...whole, items: [...whole.items, { ...act, branch: 'new shape' }] } })

  expect(await everyItem($, ROOT)).toEqual([plan('s1', 'a'), act])
  expect(await everyItem(fakeStore().$, ROOT)).toEqual([])
  expect(await itemsIn(newer, ROOT)).toHaveLength(2)
  await expect(everyItem(newer, ROOT)).rejects.toThrow(ItemsUnreadableError)
})

test('a session with two plans has the one it registered last, whichever was changed last', async () => {
  const { $ } = fakeStore()

  await changeItem($, ROOT, 'plan:a', () => plan('s1', 'a'))
  await changeItem($, ROOT, 'plan:b', () => plan('s1', 'b'))
  await changeItem($, ROOT, 'plan:a', held => ({ ...(held as PlanItem), issues: ['#43'] }))

  expect((await planOf($, ROOT, 's1'))?.slug).toBe('b')
  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['plan:a', 'plan:b'])
})

test('a change gets the held item and replaces it in place of a second entry', async () => {
  const { $ } = fakeStore()

  await changeItem($, ROOT, 'plan:a', () => plan('s1', 'a'))
  await changeItem($, ROOT, 'plan:a', held => ({ ...(held as PlanItem), issues: ['#42', '#43'] }))

  const items = await itemsIn($, ROOT)

  expect(items).toHaveLength(1)
  expect((items[0] as PlanItem).issues).toEqual(['#42', '#43'])
})

test('a write by another session between our read and our write is kept beside ours', async () => {
  const other = { version: 1, items: [act] }

  const { $ } = fakeStore({}, { key: itemsKey(ROOT), value: other, times: 1 })

  await changeItem($, ROOT, 'plan:a', () => plan('s1', 'a'))

  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['act:fix/tz', 'plan:a'])
})

test('a change that answers an item of another id is refused and nothing is written', async () => {
  const { $, values } = fakeStore()

  await expect(changeItem($, ROOT, 'plan:a', () => plan('s1', 'b'))).rejects.toMatchObject({ id: 'plan:a', got: 'plan:b' })
  await expect(changeItem($, ROOT, 'plan:a', () => plan('s1', 'b'))).rejects.toBeInstanceOf(ItemIdError)
  expect(values.has(itemsKey(ROOT))).toBe(false)
})

test('ending an item leaves the others and says whether it was there', async () => {
  const { $ } = fakeStore()

  await changeItem($, ROOT, 'plan:a', () => plan('s1', 'a'))
  await changeItem($, ROOT, itemId(act), () => act)

  expect(await endItem($, ROOT, 'plan:a')).toBe(true)
  expect(await endItem($, ROOT, 'plan:a')).toBe(false)
  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['act:fix/tz'])
})

test('an item ends or moves only while the session named still holds it, and a moved plan is that session\'s newest', async () => {
  const { $ } = fakeStore({ [itemsKey(ROOT)]: { version: 1, items: [plan('s1', 'a'), plan('s2', 'b')] } })

  expect(await endItem($, ROOT, 'plan:a', 's2')).toBe(false)
  expect(await moveItem($, ROOT, 'plan:a', 's3', 's2')).toBe(false)
  expect((await itemsIn($, ROOT)).map(item => item.session)).toEqual(['s1', 's2'])

  expect(await moveItem($, ROOT, 'plan:a', 's1', 's2')).toBe(true)
  expect(await planOf($, ROOT, 's1')).toBeNull()
  expect(await planOf($, ROOT, 's2')).toEqual(plan('s2', 'a'))
  expect(await endItem($, ROOT, 'plan:a', 's2')).toBe(true)
  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['plan:b'])
})

test('a recorded merge and a handoff summary are kept, and entries from before them read without', async () => {
  const merged = withBranch({ ...plan('s1', 'a'), handedOffAt: 'then', handoff: '#1 feat/a' }, 'feat/a', { merged: 'c1', pull: 1 })
  const { $ } = fakeStore({ [itemsKey(ROOT)]: { version: 1, items: [merged, plan('s1', 'b'), withBranch({ ...act, handoff: '#2 fix/tz' }, 'fix/tz', { merged: 'c2' })] } })

  expect(await itemsIn($, ROOT)).toEqual([merged, plan('s1', 'b'), { ...act, handoff: '#2 fix/tz', branch: { ...act.branch, merged: 'c2' } }])
})

test('a broken stored value reads as no items, and an entry that does not read is left out', async () => {
  const broken = { version: 1, items: [{ ...plan('s1', 'a'), stacks: 'none' }, plan('s1', 'b'), 7] }

  const { $ } = fakeStore({ [itemsKey(ROOT)]: broken, [itemsKey('/other')]: 'garbage', [itemsKey('/old')]: { version: 2, items: [act] } })

  expect((await itemsIn($, ROOT)).map(itemId)).toEqual(['plan:b'])
  expect(await itemsIn($, '/other')).toEqual([])
  expect(await itemsIn($, '/old')).toEqual([])
  expect(await itemsIn($, '/missing')).toEqual([])
})

test('a write keeps an entry that does not read, in its place, and ending an item keeps it too', async () => {
  const unreadable = { ...plan('s1', 'a'), stacks: 'none' }
  const { $, values } = fakeStore({ [itemsKey(ROOT)]: { version: 1, items: [unreadable, 7, plan('s1', 'b')] } })

  await changeItem($, ROOT, 'plan:b', held => ({ ...(held as PlanItem), issues: ['#43'] }))
  await changeItem($, ROOT, itemId(act), () => act)

  const stored = (values.get(itemsKey(ROOT)) as { items: unknown[] }).items

  expect(stored[0]).toEqual(unreadable)
  expect(stored[1]).toBe(7)
  expect(stored).toHaveLength(4)

  expect(await endItem($, ROOT, 'plan:b')).toBe(true)
  expect((values.get(itemsKey(ROOT)) as { items: unknown[] }).items).toEqual([unreadable, 7, act])
})

test('a value of another version or shape is not overwritten, by a change or by ending an item, and reads as none', async () => {
  const newer = { version: 2, items: [act] }
  const { $, values } = fakeStore({ [itemsKey(ROOT)]: newer, [itemsKey('/odd')]: 'garbage' })

  await expect(changeItem($, ROOT, 'plan:a', () => plan('s1', 'a'))).rejects.toBeInstanceOf(ItemsUnreadableError)
  await expect(endItem($, ROOT, 'plan:a')).rejects.toBeInstanceOf(ItemsUnreadableError)
  await expect(changeItem($, '/odd', 'plan:a', () => plan('s1', 'a'))).rejects.toMatchObject({ repo: '/odd' })
  expect(values.get(itemsKey(ROOT))).toBe(newer)
  expect(values.get(itemsKey('/odd'))).toBe('garbage')
  expect(await itemsIn($, ROOT)).toEqual([])
})
