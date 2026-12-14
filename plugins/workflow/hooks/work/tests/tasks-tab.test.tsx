import { expect, test } from 'claude-code/testing'

import type { TaskStatus } from '../items/status'
import type { ActItem } from '../items/model'
import { itemsKey } from '../items/registry'
import { recordsDir } from '../record-files'
import type { GateState } from '../records'
import { COPY, DRAFT, FOLDER, BOTTOM, SLUG, UPPER, keptItems } from './items-kit'
import { DOCS, gate as seed, withBottomWorktree, REGISTERED, registeredPlan, start, tick, UPPER_COPY, UPPER_FOLDER } from './registered-kit'
import { ROOT, type TestEngine, type TestOn } from './fixtures'
import { keptScope } from './scope-kit'
import { openTab, spawnImplementer, texts } from './session-kit'
import { row } from './tasks-tab-kit'
import { attachedTo } from './work-tab-kit'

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
const FAR = { ...GHOST, session: 's2', slug: 'far', draft: `${ROOT}/.tasks/drafts/far/plan.md` }
const STATUS_CASES: { status: TaskStatus; ticked: boolean; gate: GateState | null; isRunning: boolean; row: string }[] = [
  { status: 'not-started', ticked: false, gate: null, isRunning: false, row: '○ T1 Writer not started' },
  { status: 'working', ticked: false, gate: null, isRunning: true, row: '● T1 Writer working' },
  { status: 'work-complete', ticked: true, gate: null, isRunning: false, row: '◑ T1 Writer built' },
  { status: 'reviewing', ticked: true, gate: 'ledger', isRunning: false, row: '◎ T1 Writer reviewing' },
  { status: 'fixing', ticked: true, gate: 'ledger', isRunning: true, row: '↻ T1 Writer fixing' },
  { status: 'complete', ticked: true, gate: 'pass', isRunning: false, row: '✓ T1 Writer complete' },
]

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

  expect(await texts(ui)).toEqual(expect.arrayContaining([' 2/5 complete', ' · draft']))
  await ui.unmount()
})

test('each branch of each stack is drawn in order with its tasks, then the tasks no branch holds, then Review', async ($, on) => {
  await start($, on, registeredPlan())

  const ui = await openTab($, 'tasks')
  const drawn = (await texts(ui)).map(text => text.trim())
  const order = ['Stack 1 · on main', BOTTOM, 'T1 Writer', 'T3 Escape', UPPER, 'T2 Button', 'Stack 2 · on main', DOCS, 'T5 Docs', 'No branch', 'T4 Probe', 'WAVES', 'REVIEW']

  const places = order.map(text => drawn.findIndex(drawnText => drawnText === text || (text.length < 8 && text === text.toUpperCase() && drawnText.startsWith(`${text} `))))

  expect(places.every(place => place >= 0)).toBe(true)
  expect(places).toEqual([...places].sort((a, b) => a - b))
  await ui.unmount()
})

test('a unit that waits for a review on another branch says which review', async ($, on) => {
  await start($, on, registeredPlan(UPPER_FOLDER), {}, { bottom: tick(REGISTERED, 'T1') })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T2')).toBe(`○ T2 Button after T1 until the review of ${BOTTOM} passed`)
  expect(await row(ui, 'T3')).toBe('○ T3 Escape not started')
  await ui.unmount()
})

test('a ticked step whose agent runs shows the agent line under it', async ($, on) => {
  await start($, on, registeredPlan(), { gates: [seed(FOLDER, BOTTOM, 'ledger')] }, { bottom: STEPPED })
  await spawnImplementer($, 'Build T1.1 of the plan', 'Core', FOLDER)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(await row(ui, 'T1.1')).toBe('↻ T1.1 Core fixing')
  expect(drawn[drawn.findIndex(text => text.startsWith('T1.1 ')) + 2]).toMatch(/^ {6}⚙ junior · starting · now$/)
  await ui.unmount()
})

test('the Review line counts the branches whose last gate passed and the findings waiting on the person', async ($, on) => {
  const files = { [`${recordsDir(FOLDER, BOTTOM)}/review.json`]: REVIEW_FILE }

  await start($, on, registeredPlan(UPPER_FOLDER), { files, gates: [seed(FOLDER, BOTTOM, 'pass'), seed(UPPER_FOLDER, UPPER, 'ledger')] })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toEqual(expect.arrayContaining(['1 of 3 branches passed', '◆ 1 on you']))
  await ui.unmount()
})

test('the plan of another session that is attached is drawn alone, every line dimmed', async ($, on) => {
  const other = { ...registeredPlan(), session: 's2', slug: 'other', draft: `${ROOT}/.tasks/drafts/other/plan.md` }
  const store = keptItems([registeredPlan(), other], REGISTERED)

  attachedTo(on, 'plan:other')
  await start($, on, registeredPlan(), { store, files: { [other.draft]: REGISTERED }, dirs: DOCS_DIRS })

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)
  const after = (await ui.findAll({ type: 'Text' })).slice(drawn.indexOf('other') - drawn.length)

  expect(drawn).not.toContain(SLUG)
  expect(drawn.some(text => text.includes('Other'))).toBe(false)
  expect(after.length).toBeGreaterThan(10)
  expect(after.every(text => text.props.dimColor === true)).toBe(true)
  await ui.unmount()
})

/** A session whose registered plan has a worktree that holds a plan of its own, which no work holds, with an implementer building T2 in it. */
async function startWithLoosePlan($: TestEngine, on: TestOn) {
  const own = REGISTERED.replace(`**Branch:** ${BOTTOM}`, `**Branch:** ${UPPER}`)

  await start($, on, registeredPlan(), { dirs: DOCS_DIRS }, { upper: own })
  await spawnImplementer($, 'Build T2 of the plan', 'Button', UPPER_FOLDER)
}

test('an attached plan is drawn once, and the plan of a worktree no work holds is not drawn beside it', async ($, on) => {
  await startWithLoosePlan($, on)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(drawn.filter(text => text === SLUG)).toHaveLength(1)
  expect(drawn).not.toContain(` · ${SLUG}`)
  await ui.unmount()
})

test('without attached work the plan of a worktree no work holds is drawn from its checkout', async ($, on) => {
  keptScope(on, { kind: 'none' })
  await startWithLoosePlan($, on)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(drawn.filter(text => text === SLUG)).toHaveLength(0)
  expect(drawn.filter(text => text === ` · ${SLUG}`)).toHaveLength(1)
  expect(drawn.filter(text => text === UPPER)).toHaveLength(1)
  expect(await row(ui, 'T2', UPPER)).toBe('● T2 Button working')
  await ui.unmount()
})

test('attached act-first work has no plan, which the tab says in one line', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey(ROOT), { version: 1, items: [ACT] })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toEqual(['This work is an act-first change, so it has no plan.'])
  await ui.unmount()
})

test('with no work and no plan to show the tab keeps its empty text', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey(ROOT), { version: 1, items: [] })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toEqual(['No plan to show. Write one with workflow:plan-first.'])
  await ui.unmount()
})

test('a ticked task whose worktree is gone is complete when the plan on origin/main holds its tick', async ($, on) => {
  await start($, on, withBottomWorktree(null), { merged: tick(REGISTERED, 'T1') })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T1')).toBe('✓ T1 Writer complete')
  await ui.unmount()
})

test('a tick written in the base checkout is no merge: only what origin/main holds is', async ($, on) => {
  await start($, on, registeredPlan(), { files: { [BASE_COPY]: tick(REGISTERED, 'T1') } })

  const ui = await openTab($, 'tasks')

  expect(await row(ui, 'T1')).toBe('◑ T1 Writer built')
  await ui.unmount()
})

test('a branch whose tasks are all merged counts as passed once its worktree is gone', async ($, on) => {
  await start($, on, withBottomWorktree(null), { merged: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openTab($, 'tasks')

  expect(await texts(ui)).toContain('1 of 3 branches passed')
  await ui.unmount()
})

/** A session that registered the plan GHOST, with no copy of it, and beside it the plan FAR of another session. */
async function startWithGhostAndFar($: TestEngine, on: TestOn) {
  await start($, on, GHOST, { store: keptItems([GHOST, FAR], null) })
}

test('an attached plan with no copy shows its slug and says so', async ($, on) => {
  const line = 'No copy of its plan.md was found.'

  await startWithGhostAndFar($, on)

  const mine = await openTab($, 'tasks')

  expect((await texts(mine)).filter(text => text.trim() === line)).toHaveLength(1)
  expect((await mine.find({ type: 'Text', text: /^ghost$/ }))?.props.dimColor).toBe(false)
  await mine.unmount()
})

test('an attached plan of another session with no copy is dimmed', async ($, on) => {
  attachedTo(on, 'plan:far')
  await startWithGhostAndFar($, on)

  const ui = await openTab($, 'tasks')

  expect((await ui.findAll({ type: 'Text', text: /No copy/ })).map(text => text.props.dimColor)).toEqual([true])
  expect((await ui.find({ type: 'Text', text: /^far$/ }))?.props.dimColor).toBe(true)
  expect((await texts(ui)).includes('ghost')).toBe(false)
  await ui.unmount()
})

test('a worktree an attached plan holds shows that plan only, not another plan its checkout has', async ($, on) => {
  await start($, on, GHOST, { dirs: DOCS_DIRS })

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)

  expect(drawn).toContain('ghost')
  expect(drawn).not.toContain(` · ${SLUG}`)
  await ui.unmount()
})
