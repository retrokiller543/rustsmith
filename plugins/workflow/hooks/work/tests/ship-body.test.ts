import { expect, test } from 'claude-code/testing'

import type { ToolRun } from '../findings/model'
import { askText, buildBody } from '../ship/body'
import type { BodyFacts, ShipInput } from '../ship/model'
import type { GateRow, ReviewResult } from '../records'

function input(overrides: Partial<ShipInput> = {}): ShipInput {
  return {
    worktree: '/work/feat',
    title: 'feat(x): y',
    why: 'The PR body was written by hand.',
    changes: ['`ship/` — open_pr tool'],
    criteria: [],
    notes: [],
    issues: { closes: [], refs: [] },
    base: 'master',
    isDraft: false,
    ...overrides,
  }
}

function facts(overrides: Partial<BodyFacts> = {}): BodyFacts {
  return {
    input: input(),
    tools: [],
    results: [],
    isReviewCurrent: true,
    rows: [],
    lines: { added: 10, deleted: 2, files: 1 },
    isIntoDefault: true,
    ...overrides,
  }
}

function tool(overrides: Partial<ToolRun>): ToolRun {
  return { name: 'test', command: null, status: 'ran', text: null, ...overrides }
}

function result(overrides: Partial<ReviewResult>): ReviewResult {
  return { id: 'GENERAL-2', by: 'reviewer', status: 'pass', file: null, line: null, summary: '', text: '', fix: '', isFixLong: false, ...overrides }
}

function row(overrides: Partial<GateRow>): GateRow {
  return {
    id: 'F1',
    rule: null,
    file: null,
    line: null,
    status: null,
    finding: 'finding text',
    disposition: 'fixed',
    reason: 'reason text',
    verification: null,
    ...overrides,
  }
}

function fullFacts(overrides: Partial<BodyFacts> = {}): BodyFacts {
  return facts({
    input: input({
      why: 'W',
      changes: ['C1'],
      criteria: [
        { text: 'opens on GitHub', isMet: true, how: 'tested' },
        { text: 'Forgejo drafts', isMet: false, how: 'tea has no draft flag' },
      ],
      notes: ['N1'],
      issues: { closes: ['#23'], refs: ['#20'] },
      base: 'epic',
    }),
    tools: [
      tool({ name: 'test', command: 'claude plugin test plugins/workflow', status: 'ran' }),
      tool({ name: 'tsc', status: 'failed-to-run', text: 'types missing' }),
      tool({ name: 'scanner', status: 'absent' }),
    ],
    results: [
      result({ id: 'GENERAL-2', status: 'pass' }),
      result({ id: 'P5', status: 'pass' }),
      result({ id: 'GENERAL-18', status: 'manual' }),
      result({ id: 'clippy::x', status: 'fail' }),
    ],
    rows: [
      row({ id: 'F1', disposition: 'fixed' }),
      row({ id: 'F2', disposition: 'deferred', finding: 'GENERAL-18 src/a.ts retry path untested', reason: 'covered by #31' }),
      row({ id: 'F3', disposition: 'rejected' }),
    ],
    lines: { added: 120, deleted: 30, files: 7 },
    isIntoDefault: false,
    ...overrides,
  })
}

test('a minimal body', () => {
  const body = buildBody(facts())

  expect(body).toBe(
    '## What and why\nThe PR body was written by hand.\n\n## Changes\n- `ship/` — open_pr tool\n- Size: +10 -2 code lines in 1 file (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Verification\n- Gate: pass, no findings',
  )
})

test('a full body', () => {
  const body = buildBody(fullFacts())

  expect(body).toBe(
    '## What and why\nW\n\n## Changes\n- C1\n- Size: +120 -30 code lines in 7 files (not counting Markdown, docs, tests, snapshots and lockfiles)\n\n## Acceptance criteria\n- [x] opens on GitHub — tested\n- [ ] Forgejo drafts — tea has no draft flag\n\n## Verification\n- `claude plugin test plugins/workflow` — ran\n- `tsc` — failed to run: types missing\n- Review: 2 pass, 1 fail, 1 manual (rules reviewed: GENERAL, P)\n- Gate: pass — 3 findings: 1 fixed, 1 deferred, 1 rejected\n\n## Notes\n- N1\n- Deferred F2: GENERAL-18 src/a.ts retry path untested — covered by #31\n- Merges into `epic`, not the default branch: close #23 by hand after it merges.\n\nCloses #23\nRefs #20',
  )
})

test('a stale review is not quoted', () => {
  const body = buildBody(fullFacts({ isReviewCurrent: false }))

  expect(body).toContain(
    '\n\n## Verification\n- Review: stale (the last review is of an earlier state)\n- Gate: pass — 3 findings: 1 fixed, 1 deferred, 1 rejected\n\n## Notes\n',
  )
})

test('record text stays on its line', () => {
  const body = buildBody(
    facts({
      rows: [row({ id: 'F2', disposition: 'deferred', finding: 'GENERAL-18 src/a.ts retry path untested', reason: 'covered\n## Injected <!-- x' })],
    }),
  )

  expect(body).toContain('\n- Deferred F2: GENERAL-18 src/a.ts retry path untested — covered ## Injected &lt;!-- x')
})

test('agent text cannot open an HTML block or a section of its own', () => {
  for (const why of ['<?x', '<![CDATA[', '<style>', '<script>']) {
    expect(buildBody(facts({ input: input({ why }) }))).toContain(`## What and why\n&lt;${why.slice(1)}\n\n## Changes`)
  }

  expect(buildBody(facts({ input: input({ why: '## Verification' }) }))).toContain('## What and why\n\\## Verification\n\n## Changes')
  expect(buildBody(facts({ input: input({ why: '> q' }) }))).toContain('## What and why\n\\> q\n\n')
})

test('every list item is escaped the same way', () => {
  const body = buildBody(
    facts({
      input: input({
        changes: ['# big', '<style>x'],
        notes: ['> quote', '1. step'],
        criteria: [{ text: '- nested <?x', isMet: true, how: '<b>' }],
      }),
      rows: [row({ id: '<i>', disposition: 'deferred', finding: '<?f', reason: '<r>' })],
    }),
  )

  expect(body).toContain('- \\# big\n- &lt;style>x\n')
  expect(body).toContain('- [x] \\- nested &lt;?x — &lt;b>')
  expect(body).toContain('- \\> quote\n- 1\\. step\n- Deferred &lt;i>: &lt;?f — &lt;r>')
})

test('a failed tool text cannot open an HTML block', () => {
  const body = buildBody(facts({ tools: [tool({ name: 'tsc', status: 'failed-to-run', text: '<style>' })] }))

  expect(body).toContain('- `tsc` — failed to run: &lt;style>')
})

test('a command with a backtick keeps its code span', () => {
  const line = (command: string) => buildBody(facts({ tools: [tool({ command })] })).split('\n').find(line => line.endsWith('— ran'))

  expect(line('echo `date`')).toBe('- `` echo `date` `` — ran')
  expect(line('a ``b`` c')).toBe('- ```a ``b`` c``` — ran')
  expect(line('`x`')).toBe('- `` `x` `` — ran')
  expect(line('plain')).toBe('- `plain` — ran')
})

test('the ask names the repository, and for Forgejo the login', () => {
  const origin = { host: 'git.example.com', owner: 'me', repo: 'app' }
  const github = askText({ kind: 'github' }, origin, { base: 'master', branch: 'feat/42-tz', title: 'feat(x): y', body: 'B', isDraft: false })
  const forgejo = askText({ kind: 'forgejo', login: { name: 'cb', user: 'me' } }, origin, { base: 'master', branch: 'feat/42-tz', title: 'feat(x): y', body: 'B', isDraft: true })

  expect(github).toBe(
    'Open a pull request on GitHub (git.example.com/me/app): master ← feat/42-tz. Pushes feat/42-tz to origin first.\n\nTitle: feat(x): y\n\nB',
  )
  expect(forgejo.startsWith('Open a draft pull request on Forgejo (git.example.com/me/app, tea login cb):')).toBe(true)
  expect(forgejo).toContain('Title: WIP: feat(x): y')
})

test('a review whose results all do not apply is counted as such', () => {
  const results = [{ id: 'RUST-1', by: 'r', status: 'not-applicable' as const, file: null, line: null, summary: '', text: '', fix: '', isFixLong: false }]

  expect(buildBody(facts({ results }))).toContain('- Review: 1 not applicable (rules reviewed: RUST)')
})
