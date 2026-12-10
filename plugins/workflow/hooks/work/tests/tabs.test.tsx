import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { parseGate, parseReview, readResult } from '../records'
import { briefOf } from '../view/shared'
import { BRANCH, fakeHost, PANE, startSession, TREE, type TestEngine, type TestOn } from './fixtures'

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

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

async function openTab($: TestEngine, tab: 'review' | 'tasks') {
  await $.command.run({
    command: 'work',
    args: tab,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return $.ui.mount({ ...PANE, requestId: `workflow-${tab}`, props: { ...PANE.props, title: tab } })
}

/** What openReview writes into the records: a stale fingerprint, or other findings or gate rows. */
type Records = { isStale?: boolean; results?: object[]; rows?: object[] }

async function openReview($: TestEngine, on: TestOn, { isStale = false, results = REVIEW.results, rows = GATE.rows }: Records = {}) {
  const fingerprint = isStale ? '0000' : await sha256(DIFF + UNTRACKED)

  fakeHost(on, {
    commands: { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } },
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
  expect(plan.tasks[1]).toEqual({ id: 'T2', title: 'format offsets', done: false, tier: 'junior', dependsOn: ['T1'] })
  expect(plan.tasks[2]?.tier).toBe('senior')
  expect(plan.tasks[3]).toMatchObject({ id: 'Review', title: '', tier: 'standard' })
})

test('records of another version or with unknown states are ignored', () => {
  expect(parseReview({ ...REVIEW, version: 2 })).toBeNull()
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

test('a review of an older working tree is marked stale', async ($, on) => {
  const ui = await openReview($, on, { isStale: true })

  expect((await ui.find({ type: 'Text', text: /^ {2}review/ }))?.text).toBe(
    '  review failing (1 fail, 1 manual), stale · gate fixing (1 to decide), stale',
  )
  await ui.unmount()
})

test('the tasks tab marks done, ready, waiting and running tasks', async ($, on) => {
  fakeHost(on, {
    commands: { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } },
    plans: { '2026-12-05-tz': PLAN },
  })
  await startSession($)
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt: `**Worktree:** ${TREE}\nBuild T2 of the plan`,
    description: 'format offsets',
    subagentType: 'workflow:junior-implementer',
    parentModel: 'claude-opus-5-5',
    provider: { plugin: 'workflow', tier: 'user' },
    background: false,
    fork: false,
  })

  const ui = await openTab($, 'tasks')

  expect((await ui.find({ type: 'Text', text: /2026-12-05-tz/ }))?.text).toBe('  2026-12-05-tz · 1/4')
  expect((await ui.find({ type: 'Text', text: /^T1 / }))?.text).toBe('T1 parse offsets')
  expect((await ui.find({ type: 'Text', text: /^ {6}junior/ }))?.text).toMatch(/^ {6}junior · /)
  expect((await ui.find({ type: 'Text', text: /after T2/ }))?.text).toBe(' · senior · after T2')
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
