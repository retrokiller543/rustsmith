import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { parseGate, parseReview, readResult } from '../records'
import type { ActItem, WorkItem } from '../items/model'
import { briefOf } from '../view/shared'
import { BRANCH, fakeHost, NO_FORGE, ROOT, TREE, type TestEngine, type TestOn } from './fixtures'
import { BOTTOM, FOLDER, keptItems, unset, UPPER } from './items-kit'
import { gate, REGISTERED, registeredPlan, start, tick, UPPER_FOLDER } from './registered-kit'
import { mountBand, openSidebar, openTab, sha256, spawnImplementer, startSession, texts } from './session-kit'

const PULL = { number: 12, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/12', branch: BOTTOM, commit: 'abc', comments: 0, checks: ['FAILURE'] }
const ACT: ActItem = { kind: 'act', session: 's1', goal: 'fix the typo', issues: [], base: 'main', branch: { name: 'fix/typo', tasks: [], worktree: null, pull: null }, handedOffAt: null }

const HEAD = '3f2c9e1'
const RECORDS = `${TREE}/.tasks/feat+42-tz`
const DIFF = 'diff --git a/src/tz.rs b/src/tz.rs\n'
const UNTRACKED = 'src/offsets.rs\n'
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
const REVIEW = {
  version: 1,
  branch: BRANCH,
  head: HEAD,
  at: '2026-12-10T16:40:00Z',
  scope: 'working tree',
  verdict: 'failing',
  results: [
    { id: 'GENERAL-2', by: 'rules:reviewer', status: 'fail', file: 'src/tz.rs', line: 88, text: 'error discarded' },
    { id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', text: 'decide on a test' },
    { id: 'RUST-8', by: 'rust-core:reviewer', status: 'pass' },
  ],
  tools: [{ name: 'clippy', status: 'failed-to-run', text: 'linker error' }],
}
const LONG = 'The question text is written to the file unescaped. A newline in it breaks the format. Escape it before writing.'
const FINDING = { id: 'GENERAL-7', by: 'rules:reviewer', status: 'fail', file: 'src/inbox/store.ts', line: 69, text: LONG }
const KEY = `review:${TREE}:GENERAL-7:src/inbox/store.ts:69`
const BRIEFS: [string, string][] = [
  ['Use a typed error, e.g. thiserror. Then map it.', 'Use a typed error, e.g. thiserror.'],
  ['Name it, i.e. the type. Done.', 'Name it, i.e. the type.'],
  ['Never panic here! Return an error.', 'Never panic here!'],
  ['Fix store.ts:69 now', 'Fix store.ts:69 now'],
]
const GATE = {
  version: 1,
  kind: 'code',
  branch: BRANCH,
  head: HEAD,
  at: '2026-12-10T16:55:00Z',
  issue: '#42',
  state: 'fixing',
  rows: [
    { id: 'F1', finding: 'GENERAL-2 error discarded', disposition: 'fixed', verification: 'resolved' },
    { id: 'F2', finding: 'GENERAL-18 retry untested', disposition: 'needs-decision', verification: null },
  ],
}

/** What openReview writes into the records: a stale fingerprint, or other findings or gate rows. */
type Records = { isStale?: boolean; results?: object[]; rows?: object[] }

async function openReview($: TestEngine, on: TestOn, { isStale = false, results = REVIEW.results, rows = GATE.rows }: Records = {}) {
  const fingerprint = isStale ? '0000' : await sha256(DIFF + UNTRACKED)

  fakeHost(on, {
    commands: NO_FORGE,
    commandsIn: WORKTREE_GIT,
    heads: { [TREE]: HEAD },
    files: {
      [`${RECORDS}/review.json`]: JSON.stringify({ ...REVIEW, results, fingerprint }),
      [`${RECORDS}/gate.json`]: JSON.stringify({ ...GATE, rows, fingerprint }),
    },
  })
  await startSession($)

  return openTab($, 'review')
}

const WORKTREE_GIT = {
  [TREE]: {
    'git diff HEAD --binary': { stdout: DIFF },
    'git ls-files --others --exclude-standard': { stdout: UNTRACKED },
  },
}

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

test('the review tab shows the open findings and undecided gate rows of a current review', async ($, on) => {
  const ui = await openReview($, on)

  expect((await ui.find({ type: 'Text', text: /^ {2}review/ }))?.text).toBe(
    '  review failing (1 fail, 1 manual) · gate fixing (1 to decide)',
  )
  expect((await ui.find({ type: 'Text', text: /GENERAL-2/ }))?.text).toBe('  ✗ GENERAL-2  tz.rs:88')
  expect((await ui.find({ type: 'Text', text: /failed to run/ }))?.text).toMatch(/1 passed · failed to run: clippy$/)
  expect((await ui.find({ type: 'Text', text: /retry untested/ }))?.text).toBe('  F2 needs-decision  GENERAL-18 retry untested')
  expect(await ui.find({ type: 'Text', text: /^ {4}error discarded$/ })).toBeDefined()
  await ui.unmount()
})

test('an open gate row is drawn in the review tab as open', async ($, on) => {
  const row = { id: 'F3', finding: 'GENERAL-2 src/tz.rs:88 error discarded', disposition: 'open', verification: null }
  const ui = await openReview($, on, { rows: [row] })

  expect((await ui.find({ type: 'Text', text: /F3 / }))?.text).toBe('  F3 open  GENERAL-2 src/tz.rs:88 error discarded')
  await ui.unmount()
})

test('a review of an older working tree is marked stale', async ($, on) => {
  const ui = await openReview($, on, { isStale: true })

  expect((await ui.find({ type: 'Text', text: /^ {2}review/ }))?.text).toBe(
    '  review failing (1 fail, 1 manual), stale · gate fixing (1 to decide), stale',
  )
  await ui.unmount()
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

test('a finding without a summary is two lines: its id and place, then the first sentence of its text', async ($, on) => {
  const ui = await openReview($, on, { results: [FINDING] })

  expect((await ui.find({ type: 'Text', text: /store\.ts:69/ }))?.text).toBe('  ✗ GENERAL-7  store.ts:69')
  expect((await ui.find({ type: 'Text', text: /^ {4}The question/ }))?.text).toBe('    The question text is written to the file unescaped.')
  expect(await ui.find({ type: 'Text', text: /A newline/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /src\/inbox/ })).toBeUndefined()
  await ui.unmount()
})

test('a finding with a summary draws the summary and not the text', async ($, on) => {
  const ui = await openReview($, on, { results: [{ ...FINDING, summary: 'question text unescaped' }] })

  expect(await ui.find({ type: 'Text', text: /^ {4}question text unescaped$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /The question/ })).toBeUndefined()
  await ui.unmount()
})

test('pressing a finding shows its full path and text, and pressing it again folds them', async ($, on) => {
  const ui = await openReview($, on, { results: [FINDING] })

  await ui.press({ key: KEY })
  expect(await ui.find({ type: 'Text', text: /^src\/inbox\/store\.ts:69$/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /A newline/ }))?.text).toBe(LONG)

  await ui.press({ key: KEY })
  expect(await ui.find({ type: 'Text', text: /A newline/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^src\/inbox/ })).toBeUndefined()
  await ui.unmount()
})

test('two findings of one rule and file on different lines, or the same line, draw side by side', async ($, on) => {
  const ui = await openReview($, on, { results: [FINDING, { ...FINDING, line: 70 }, { ...FINDING, line: 70 }] })

  expect((await ui.findAll({ type: 'Text', text: /^ {2}✗ GENERAL-7 {2}store\.ts:/ })).map(text => text.text)).toEqual([
    '  ✗ GENERAL-7  store.ts:69',
    '  ✗ GENERAL-7  store.ts:70',
    '  ✗ GENERAL-7  store.ts:70',
  ])
  await ui.press({ key: `${KEY.replace(':69', ':70')}-2` })
  expect((await ui.findAll({ type: 'Text', text: /^src\/inbox/ })).length).toBe(1)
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

test('a finding with no summary and no text is one line, and unfolding adds no empty line', async ($, on) => {
  const ui = await openReview($, on, { results: [{ id: 'GENERAL-9', status: 'fail' }] })

  expect(await ui.find({ type: 'Text', text: /^ {4}$/ })).toBeUndefined()
  await ui.press({ key: `review:${TREE}:GENERAL-9::` })
  expect(await ui.find({ type: 'Text', text: /^$/ })).toBeUndefined()
  await ui.unmount()
})

test('pressing a gate row shows its whole finding and reason, and pressing it again folds them', async ($, on) => {
  const finding = 'GENERAL-18 retry untested, and the retry path also has no backoff test'
  const ui = await openReview($, on, { rows: [{ id: 'F2', finding, disposition: 'needs-decision', reason: 'no harness yet', verification: null }] })
  const key = `review:${TREE}:gate:F2`

  expect(await ui.find({ type: 'Text', text: /^no harness yet$/ })).toBeUndefined()
  await ui.press({ key })
  expect((await ui.find({ type: 'Text', text: /^GENERAL-18 retry/ }))?.text).toBe(finding)
  expect(await ui.find({ type: 'Text', text: /^no harness yet$/ })).toBeDefined()
  await ui.press({ key })
  expect(await ui.find({ type: 'Text', text: /^no harness yet$/ })).toBeUndefined()
  await ui.unmount()
})

test('unfolding a gate row with no finding draws only its reason', async ($, on) => {
  const ui = await openReview($, on, { rows: [{ id: 'F3', disposition: 'needs-decision', reason: 'no harness yet' }] })

  await ui.press({ key: `review:${TREE}:gate:F3` })
  expect(await ui.find({ type: 'Text', text: /^no harness yet$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^$/ })).toBeUndefined()
  await ui.unmount()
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
