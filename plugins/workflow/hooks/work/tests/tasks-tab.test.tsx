import { expect, test } from 'claude-code/testing'

import type { TaskStatus } from '../items/status'
import type { ActItem } from '../items/model'
import { itemsKey } from '../items/registry'
import { recordsDir } from '../record-files'
import type { GateState } from '../records'
import { COPY, DRAFT, FOLDER, BOTTOM, SLUG, UPPER, keptItems } from './items-kit'
import { DOCS, gate as seed, withBottomWorktree, REGISTERED, registeredPlan, start, tick, UPPER_COPY, UPPER_FOLDER } from './registered-kit'
import { ROOT } from './fixtures'
import { openTab, spawnImplementer, texts } from './session-kit'

const STEPPED = REGISTERED.replace(
  '- [ ] **T1 — Writer** — tier: junior; files: `a.ts`; done when: x',
  ['- [ ] **T1 — Writer** — files: `a.ts`; done when: x', '  - [x] **T1.1 — Core** — tier: junior; files: `a.ts`', '  - [ ] **T1.2 — Edge** — tier: junior; files: `a.ts`'].join('\n'),
)
const REVIEW_FILE = JSON.stringify({
  version: 1,
  branch: BOTTOM,
  head: 'abc',
  at: '2026-12-10T16:40:00Z',
  scope: 'working tree',
  verdict: 'failing',
  results: [{ id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'a.ts', text: 'decide on a test' }],
  tools: [],
})
const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix it', issues: [], base: 'main', branch: { name: 'fix/x', tasks: [], worktree: null, pull: null }, handedOffAt: null }
const DOCS_DIRS = { [`${FOLDER}/docs/plans`]: [SLUG], [`${UPPER_FOLDER}/docs/plans`]: [SLUG] }
const BASE_COPY = `${ROOT}/docs/plans/${SLUG}/plan.md`
const GHOST = { ...registeredPlan(), slug: 'ghost', draft: `${ROOT}/.tasks/drafts/ghost/plan.md` }
const STATUS_CASES: { status: TaskStatus; ticked: boolean; gate: GateState | null; isRunning: boolean; row: string }[] = [
  { status: 'not-started', ticked: false, gate: null, isRunning: false, row: '○ T1 Writer · not started · junior' },
  { status: 'working', ticked: false, gate: null, isRunning: true, row: '● T1 Writer · working · junior' },
  { status: 'work-complete', ticked: true, gate: null, isRunning: false, row: '◐ T1 Writer · work complete · junior' },
  { status: 'reviewing', ticked: true, gate: 'ledger', isRunning: false, row: '◎ T1 Writer · reviewing · junior' },
  { status: 'fixing', ticked: true, gate: 'ledger', isRunning: true, row: '● T1 Writer · fixing · junior' },
  { status: 'complete', ticked: true, gate: 'pass', isRunning: false, row: '✓ T1 Writer · complete · junior' },
]

/** A row as drawn: its mark, title and details, found by the unit's ID, after the text `after` when one is given. */
async function row(ui: Awaited<ReturnType<typeof openTab>>, id: string, after = ''): Promise<string> {
  const drawn = await texts(ui)
  const from = after === '' ? 0 : drawn.indexOf(after)
  const at = drawn.findIndex((text, place) => place > from && (text === id || text.startsWith(`${id} `)))

  return at < 0 ? '' : drawn.slice(at - 1, at + 2).join('').trim()
}

for (const { status, ticked, gate, isRunning, row: expected } of STATUS_CASES) {
  test(`a registered unit that is ${status} is drawn with its mark and status`, async ($, on) => {
    const gates = gate === null ? [] : [seed(FOLDER, BOTTOM, gate)]

    await start($, on, registeredPlan(), { gates }, ticked ? { bottom: tick(REGISTERED, 'T1') } : {})

    if (isRunning) await spawnImplementer($, 'Build T1 of the plan', 'Writer', FOLDER)

    const ui = await openTab($, 'tasks')

    expect(await row(ui, 'T1')).toBe(expected)
    await ui.unmount()
  })
}

test('a plan counts its complete tasks without Review and says when it is a draft', async ($, on) => {
  await start($, on, { ...registeredPlan(), approved: null }, { gates: [seed(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1', 'T3'), draft: tick(REGISTERED, 'T2') })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toContain(' · 2/5 complete · draft')
  await ui.unmount()
})

test('each branch of each stack is drawn in order with its tasks, then the tasks no branch holds, then Review', async ($, on) => {
  await start($, on, registeredPlan())

  const ui = await openTab($, 'tasks')
  const drawn = (await texts(ui)).map(text => text.trim())
  const order = ['Stack 1 · on main', BOTTOM, 'T1 Writer', 'T3 Escape', UPPER, 'T2 Button', 'Stack 2 · on main', DOCS, 'T5 Docs', 'No branch', 'T4 Probe', 'Review']

  const places = order.map(text => drawn.indexOf(text))

  expect(places.every(place => place >= 0)).toBe(true)
  expect(places).toEqual([...places].sort((a, b) => a - b))
  await ui.unmount()
})

test('a unit that waits for a review on another branch says which review', async ($, on) => {
  await start($, on, registeredPlan(UPPER_FOLDER), {}, { bottom: tick(REGISTERED, 'T1') })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T2')).toBe(`○ T2 Button · not started · junior · after T1 until the review of ${BOTTOM} passed`)
  expect(await row(ui, 'T3')).toBe('○ T3 Escape · not started · junior')
  await ui.unmount()
})

test('a ticked step whose agent runs shows the agent line under it', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [seed(FOLDER, BOTTOM, 'ledger')] }, { bottom: STEPPED })
  await spawnImplementer($, 'Build T1.1 of the plan', 'Core', FOLDER)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(await row(ui, 'T1.1')).toBe('● T1.1 Core · fixing · junior')
  expect(drawn[drawn.findIndex(text => text.startsWith('T1.1 ')) + 2]).toMatch(/^ {12}junior · starting$/)
  await ui.unmount()
})

test('the Review line counts the branches whose last gate passed and the findings waiting on the person', async ($, on) => {
  const files = { [`${recordsDir(FOLDER, BOTTOM)}/review.json`]: REVIEW_FILE }

  await start($, on, registeredPlan(UPPER_FOLDER), { files, gates: [seed(FOLDER, BOTTOM, 'pass'), seed(UPPER_FOLDER, UPPER, 'ledger')] })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'Review')).toBe('◆ Review · 1/3 branches passed · waiting on you (1)')
  await ui.unmount()
})

test('a plan of another session comes after the own plans under Other sessions, every line dimmed', async ($, on) => {
  const other = { ...registeredPlan(), session: 's2', slug: 'other', draft: `${ROOT}/.tasks/drafts/other/plan.md` }
  const store = keptItems([registeredPlan(), other], REGISTERED)

  await start($, on, registeredPlan(), { store, files: { [other.draft]: REGISTERED }, dirs: DOCS_DIRS })

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)
  const after = (await ui.findAll({ type: 'Text' })).slice(drawn.indexOf('Other sessions'))

  expect(drawn.indexOf(SLUG)).toBeLessThan(drawn.indexOf('Other sessions'))
  expect(drawn.indexOf('Other sessions')).toBeLessThan(drawn.indexOf('other'))
  expect(after.length).toBeGreaterThan(10)
  expect(after.every(text => text.props.dimColor === true)).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^T1 Writer$/ }))?.props.dimColor).toBe(false)
  await ui.unmount()
})

test('a plan that is not registered is still drawn from its checkout, and a registered one is drawn once', async ($, on) => {
  const own = REGISTERED.replace(`**Branch:** ${BOTTOM}`, `**Branch:** ${UPPER}`)

  await start($, on, registeredPlan(), { dirs: DOCS_DIRS }, { upper: own })
  await spawnImplementer($, 'Build T2 of the plan', 'Button', UPPER_FOLDER)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(drawn.filter(text => text === SLUG)).toHaveLength(1)
  expect(drawn.filter(text => text === BOTTOM || text.includes(`  ${SLUG} · `))).toEqual([`  ${SLUG} · 0/6`])
  expect(drawn).toContain(UPPER)
  expect(await row(ui, 'T2', UPPER)).toBe('● T2 Button · working · junior')
  expect(drawn.indexOf(SLUG)).toBeLessThan(drawn.indexOf(UPPER))
  await ui.unmount()
})

test('with no plan to show the tab keeps its empty text, and an act is not drawn', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey(ROOT), { version: 1, items: [ACT] })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toEqual(['No worktree has a plan. Write one with workflow:plan-first.'])
  await ui.unmount()
})

test('a ticked task whose worktree is gone is complete when the plan on origin/main holds its tick', async ($, on) => {
  await start($, on, withBottomWorktree(null), { merged: tick(REGISTERED, 'T1') })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T1')).toBe('✓ T1 Writer · complete · junior')
  await ui.unmount()
})

test('a tick written in the base checkout is no merge: only what origin/main holds is', async ($, on) => {
  await start($, on, registeredPlan(), { files: { [BASE_COPY]: tick(REGISTERED, 'T1') } })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T1')).toBe('◐ T1 Writer · work complete · junior')
  await ui.unmount()
})

test('a branch whose tasks are all merged counts as passed once its worktree is gone', async ($, on) => {
  await start($, on, withBottomWorktree(null), { merged: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'Review')).toBe('○ Review · 1/3 branches passed')
  await ui.unmount()
})

test('a registered plan with no copy shows its slug and says so, dimmed under Other sessions when it is another session\'s', async ($, on) => {
  const other = { ...GHOST, session: 's2' }

  await start($, on, GHOST, { store: keptItems([GHOST, { ...other, slug: 'far', draft: `${ROOT}/.tasks/drafts/far/plan.md` }], null) })

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)
  const line = 'No copy of its plan.md was found.'

  expect(drawn.filter(text => text.trim() === line)).toHaveLength(2)
  expect(drawn.indexOf('ghost')).toBeLessThan(drawn.indexOf('Other sessions'))
  expect(drawn.indexOf('far')).toBeGreaterThan(drawn.indexOf('Other sessions'))
  expect((await ui.findAll({ type: 'Text', text: /No copy/ })).map(text => text.props.dimColor)).toEqual([true, true])
  expect((await ui.find({ type: 'Text', text: /^far$/ }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^ghost$/ }))?.props.dimColor).toBe(false)
  await ui.unmount()
})

test('a worktree a registered plan holds still shows another plan its checkout has', async ($, on) => {
  await start($, on, GHOST, { dirs: DOCS_DIRS })

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(drawn).toContain(BOTTOM)
  expect(drawn.some(text => text.includes(`  ${SLUG} · `))).toBe(true)
  await ui.unmount()
})
