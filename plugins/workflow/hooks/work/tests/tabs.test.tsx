import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { parseGate, parseReview, readResult } from '../records'
import { briefOf } from '../view/shared'
import { BRANCH, fakeHost, NO_FORGE } from './fixtures'
import { GATE, REVIEW } from './review-kit'
import { openTab, spawnImplementer, startSession } from './session-kit'
import { row } from './tasks-tab-kit'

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

test('the tasks tab marks a ticked task built, a running one working and one that waits on another as not started', async ($, on) => {
  fakeHost(on, {
    commands: NO_FORGE,
    plans: { '2026-12-05-tz': PLAN },
  })
  await startSession($)
  await spawnImplementer($, 'Build T2 of the plan', 'format offsets')

  const ui = await openTab($, 'tasks')

  expect((await ui.find({ type: 'Text', text: /2026-12-05-tz/ }))?.text).toBe(' · 2026-12-05-tz')
  expect(await row(ui, 'T1')).toBe('◑ T1 parse offsets built')
  expect(await row(ui, 'T2')).toBe('● T2 format offsets working')
  expect(await row(ui, 'T3')).toBe('○ T3 wire into the CLI after T2')
  expect((await ui.find({ type: 'Text', text: /^ {4}⚙ junior/ }))?.text).toMatch(/^ {4}⚙ junior · /)
  expect((await ui.find({ type: 'Text', text: /^after T2/ }))?.text).toBe('after T2')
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
