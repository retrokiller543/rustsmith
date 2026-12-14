import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { parseGate, parseReview, readResult } from '../records'
import type { ActItem, WorkItem } from '../items/model'
import { briefOf } from '../view/shared'
import { BRANCH, fakeHost, NO_FORGE, ROOT, type TestEngine, type TestOn } from './fixtures'
import { GATE, REVIEW } from './review-kit'
import { BOTTOM, FOLDER, keptItems, unset, UPPER } from './items-kit'
import { gate, REGISTERED, registeredPlan, start, tick, UPPER_FOLDER } from './registered-kit'
import { mountBand, openSidebar, openTab, spawnImplementer, startSession, texts } from './session-kit'

const PULL = { number: 12, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/12', branch: BOTTOM, commit: 'abc', comments: 0, checks: ['FAILURE'] }
const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix the typo', issues: [], base: 'main', branch: { name: 'fix/typo', tasks: [], worktree: null, pull: null }, handedOffAt: null }

const PLAN = [
  '# Timezone offsets',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '- [x] **T1 — parse offsets** (GENERAL-2) — files: `src/tz.rs`',
  '- [ ] **T2 — format offsets** — tier: junior; depends on: T1',
  '- [ ] **T3 — wire into the CLI** — tier: senior (the flag design is open); depends on: T2',
  '- [ ] **Review** — workflow:review passes',
].join('\n')
const BRIEFS: [string, string][] = [
  ['Use a typed error, e.g. thiserror. Then map it.', 'Use a typed error, e.g. thiserror.'],
  ['Name it, i.e. the type. Done.', 'Name it, i.e. the type.'],
  ['Never panic here! Return an error.', 'Never panic here!'],
  ['Fix store.ts:69 now', 'Fix store.ts:69 now'],
]

test('a plan reads into tasks with their tier and what they wait for', () => {
  const plan = parsePlan('2026-12-05-tz', PLAN)

  expect([plan.done, plan.total]).toEqual([1, 4])
  expect(plan.tasks[1]).toEqual({ id: 'T2', title: 'format offsets', done: false, tier: 'junior', dependsOn: ['T1'], parent: null })
  expect(plan.tasks[2]?.tier).toBe('senior')
  expect(plan.tasks[3]).toMatchObject({ id: 'Review', title: '', tier: 'standard' })
})

test('records of another version or with unknown states are ignored', () => {
  expect(parseReview({ ...REVIEW, version: 3 })).toBeNull()
  expect(parseGate({ ...GATE, version: 3 })).toBeNull()
  expect(parseReview({ ...REVIEW, version: 1 })).not.toBeNull()
  expect(parseReview({ ...REVIEW, version: 2 })).not.toBeNull()
  expect(parseGate({ ...GATE, version: 1 })).not.toBeNull()
  expect(parseGate({ ...GATE, version: 2 })).not.toBeNull()
  expect(parseReview({ ...REVIEW, verdict: 'great' })).toBeNull()
  expect(parseGate({ ...GATE, state: 'merged' })).toBeNull()
  expect(parseReview({ ...REVIEW, results: [{ id: 'X', status: 'maybe' }] })?.results).toEqual([])
  expect(parseReview(REVIEW)?.failedTools).toEqual(['clippy'])
})

test('the tasks tab marks done, ready, waiting and running tasks', async ($, on) => {
  fakeHost(on, {
    commands: NO_FORGE,
    plans: { '2026-12-05-tz': PLAN },
  })
  await startSession($)
  await spawnImplementer($, 'Build T2 of the plan', 'format offsets')

  const ui = await openTab($, 'tasks')

  expect((await ui.find({ type: 'Text', text: /2026-12-05-tz/ }))?.text).toBe('  2026-12-05-tz · 1/4')
  expect((await ui.find({ type: 'Text', text: /^T1 / }))?.text).toBe('T1 parse offsets')
  expect((await ui.find({ type: 'Text', text: /^ {6}junior/ }))?.text).toMatch(/^ {6}junior · /)
  expect((await ui.find({ type: 'Text', text: /after T2/ }))?.text).toBe(' · not started · senior · after T2')
  await ui.unmount()
})

test('a result keeps its summary, and a record without one reads as empty', () => {
  const raw = { id: 'GENERAL-7', status: 'fail', text: 'x' }

  expect(readResult({ ...raw, summary: 'short' })?.summary).toBe('short')
  expect(readResult(raw)?.summary).toBe('')
})

test('the first sentence of a text ends at a stop before a capital, not at e.g. or a file name', () => {
  const brief = (text: string) => briefOf({ ...readResult({ id: 'X', status: 'fail' })!, text })

  expect(BRIEFS.map(([text]) => brief(text))).toEqual(BRIEFS.map(([, expected]) => expected))
})

/** The Work tab of a session that registered `items`, whose bottom branch has these pull requests on the forge; every text it drew, in order. */
async function workTab($: TestEngine, on: TestOn, items: WorkItem[], pulls: object[] = []) {
  const commands = { 'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' }, 'gh auth status': {}, 'gh pr list': { stdout: JSON.stringify(pulls) } }

  await start($, on, registeredPlan(UPPER_FOLDER), { gates: [gate(FOLDER, BOTTOM, 'pass')], store: keptItems(items, REGISTERED), commands }, { bottom: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openSidebar($)
  const drawn = await texts(ui)

  await ui.unmount()

  return drawn
}

/** Whether these lines are all drawn, one after the other. */
function inOrder(drawn: readonly string[], wanted: readonly string[]): boolean {
  const at = wanted.map(line => drawn.indexOf(line))

  return at.every((place, index) => place >= 0 && (index === 0 || place > (at[index - 1] ?? 0)))
}

test('the work tab draws a plan with its stage, its stacks in order and each branch with its own stage and pull request', async ($, on) => {
  const drawn = await workTab($, on, [registeredPlan(UPPER_FOLDER)], [PULL])

  expect(
    inOrder(drawn, [
      '2026-12-12-export  Build',
      '  Stack 1 · on main',
      '    feat/export-core  Green · held',
      '  #12 ',
      ' CI failed',
      '  ◆ ',
      '      held: CI of #12 failed',
      '    feat/export-ui  Build',
      '  no pull request',
      '  Stack 2 · on main',
      '    feat/export-docs  Build',
    ]),
  ).toBe(true)
})

test('a branch without a worktree is one short line, and a checkout of an item is not drawn again below', async ($, on) => {
  const drawn = await workTab($, on, [registeredPlan(UPPER_FOLDER)], [PULL])

  expect(drawn.filter(text => text.includes('feat/export-docs'))).toEqual(['    feat/export-docs  Build', '    feat/export-docs'])
  expect(drawn.filter(text => text === BOTTOM || text === UPPER)).toEqual([])
  expect(drawn.filter(text => text === 'main')).toEqual(['main'])
  expect(drawn.indexOf('main')).toBeGreaterThan(drawn.indexOf('    feat/export-docs  Build'))
})

test('a pull request closed without merging puts its branch back at ship, with nothing held', async ($, on) => {
  const drawn = await workTab($, on, [registeredPlan(UPPER_FOLDER)], [{ ...PULL, state: 'CLOSED', checks: [] }])

  expect(drawn).toContain('    feat/export-core  Ship')
  expect(drawn.some(text => text.includes('held'))).toBe(false)
})

test('an act-first item follows the plans, with its one branch', async ($, on) => {
  const drawn = await workTab($, on, [ACT, registeredPlan(UPPER_FOLDER)])

  expect(inOrder(drawn, ['2026-12-12-export  Build', 'fix the typo  Build'])).toBe(false)
  expect(inOrder(drawn, ['2026-12-12-export  Build', 'fix the typo', '  fix/typo  Build', 'main'])).toBe(true)
})

test("another session's plan is dim, read-only and under its own heading", async ($, on) => {
  const other = unset({ session: 's2', slug: 'their-plan', draft: `${ROOT}/.tasks/drafts/their-plan/plan.md` })
  const drawn = await workTab($, on, [other, registeredPlan(UPPER_FOLDER)])

  expect(inOrder(drawn, ['2026-12-12-export  Build', 'Other sessions', 'their-plan  Build', '    feat/export-core  Build'])).toBe(true)
})

test('without registered work the tab draws only its checkouts and the forge line', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE })
  await startSession($)

  const ui = await openSidebar($)

  expect(await texts(ui)).toEqual(['main', '  ← you are here', '  no pull request', BRANCH, '  ← you are here', '  no pull request', 'no origin remote'])
  await ui.unmount()
})

test('the band shows the stage of the newest work, and drops it first in a narrow terminal', async ($, on) => {
  await start($, on, registeredPlan(UPPER_FOLDER), { gates: [gate(FOLDER, BOTTOM, 'pass')] }, { bottom: tick(REGISTERED, 'T1', 'T3') })

  const ui = await openSidebar($)
  const wide = await mountBand($, 120)
  const narrow = await mountBand($, 40)

  expect((await wide.find({ type: 'Text', text: /worktree/ }))?.text).toBe('3 worktrees · 1 review open · at build')
  expect((await narrow.find({ type: 'Text', text: /worktree/ }))?.text).toBe('3 worktrees · 1 review open')
  await ui.unmount()
  await wide.unmount()
  await narrow.unmount()
})
