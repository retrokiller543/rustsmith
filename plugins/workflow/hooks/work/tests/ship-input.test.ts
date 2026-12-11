import { expect, test } from 'claude-code/testing'

import { isBranchName, readShipInput } from '../ship/input'
import type { ShipInput } from '../ship/model'

const REQUIRED = {
  worktree: '/w/a',
  title: 'fix(work): keep the gate',
  why: 'The gate forgets rows',
  changes: ['gate/tool.ts - keep the rows'],
  base: 'master',
}

const FULL = {
  ...REQUIRED,
  criteria: [{ text: 'rows survive a restart', met: true, how: 'gate.test.tsx' }],
  notes: ['follow-up: the ledger view'],
  issues: { closes: ['#42'], refs: ['acme/app#7'] },
  draft: true,
}

const READ: ShipInput = {
  worktree: '/w/a',
  title: 'fix(work): keep the gate',
  why: 'The gate forgets rows',
  changes: ['gate/tool.ts - keep the rows'],
  criteria: [{ text: 'rows survive a restart', isMet: true, how: 'gate.test.tsx' }],
  notes: ['follow-up: the ledger view'],
  issues: { closes: ['#42'], refs: ['acme/app#7'] },
  base: 'master',
  isDraft: true,
}

test('a full input is read', () => {
  expect(readShipInput(FULL)).toEqual(READ)
})

test('optional fields default', () => {
  expect(readShipInput(REQUIRED)).toEqual({
    worktree: '/w/a',
    title: 'fix(work): keep the gate',
    why: 'The gate forgets rows',
    changes: ['gate/tool.ts - keep the rows'],
    criteria: [],
    notes: [],
    issues: { closes: [], refs: [] },
    base: 'master',
    isDraft: false,
  })
})

test('required fields are named', () => {
  expect(readShipInput({ ...REQUIRED, title: undefined })).toBe('open_pr needs title.')
  expect(readShipInput({ ...REQUIRED, changes: ['  '] })).toBe('open_pr needs at least one line in changes.')
})

test('agent text stays on its line', () => {
  expect(readShipInput({ ...REQUIRED, why: 'one\n## Fake' })).toMatchObject({ why: 'one ## Fake' })
  expect(readShipInput({ ...REQUIRED, changes: ['a\n## Fake'] })).toMatchObject({ changes: ['a ## Fake'] })
  expect(readShipInput({ ...REQUIRED, notes: ['x <!-- y'] })).toMatchObject({ notes: ['x &lt;!-- y'] })
})

test('a title that is no Conventional Commits header is refused', () => {
  expect(readShipInput({ ...REQUIRED, title: 'Add thing' })).toBe(
    'title must be a Conventional Commits header, such as feat(scope): summary.',
  )
  expect(readShipInput({ ...REQUIRED, title: 'feat(work)!: x' })).toMatchObject({ title: 'feat(work)!: x' })
})

test('base must be a plain branch name', () => {
  const error = 'base must be a branch name, such as master or feat/20/22-gate.'

  for (const base of ['--output=x', 'a..b', 'feat/', 'x.lock']) {
    expect(readShipInput({ ...REQUIRED, base })).toBe(error)
  }
  expect(readShipInput({ ...REQUIRED, base: 'feat/20/22-gate' })).toMatchObject({ base: 'feat/20/22-gate' })
})

test('issue references are checked', () => {
  expect(readShipInput({ ...REQUIRED, issues: { closes: ['42'] } })).toBe(
    '"42" is not an issue reference such as #42 or owner/repo#42.',
  )
  expect(readShipInput({ ...REQUIRED, issues: { refs: ['acme/app#7'] } })).toMatchObject({
    issues: { closes: [], refs: ['acme/app#7'] },
  })
})

test('worktree loses trailing slashes', () => {
  expect(readShipInput({ ...REQUIRED, worktree: '/w/a/' })).toMatchObject({ worktree: '/w/a' })
})

test('a worktree path is kept exactly as given', () => {
  expect(readShipInput({ ...REQUIRED, worktree: '/w/a  b' })).toMatchObject({ worktree: '/w/a  b' })
})

test('a relative worktree path is refused', () => {
  expect(readShipInput({ ...REQUIRED, worktree: 'w/a' })).toBe('worktree must be an absolute path.')
})

test('a worktree path with a control character is refused', () => {
  expect(readShipInput({ ...REQUIRED, worktree: '/w/a\nb' })).toBe('worktree must not contain control characters.')
})

test('a closing keyword before an issue reference is refused in free text', () => {
  const says = (field: string, match: string) => `${field} says "${match}", which would close an issue; list issues to close in issues.closes.`
  const cases: [Record<string, unknown>, string][] = [
    [{ notes: ['also Fixes #12'] }, says('notes', 'Fixes #12')],
    [{ why: 'it closed acme/app#7 by accident' }, says('why', 'closed acme/app#7')],
    [{ changes: ['resolves: #3 here'] }, says('changes', 'resolves: #3')],
    [{ criteria: [{ text: 'FIX #4', met: true }] }, says('criteria', 'FIX #4')],
    [{ criteria: [{ text: 'ok', met: true, how: 'Resolved https://github.com/a/b/issues/9' }] }, says('criteria', 'Resolved https://github.com/a/b/issues/9')],
    [{ title: 'fix(work): close #5' }, says('title', 'close #5')],
  ]

  for (const [override, message] of cases) {
    expect(readShipInput({ ...REQUIRED, ...override })).toBe(message)
  }

  expect(readShipInput({ ...REQUIRED, notes: ['prefix #12', 'the fix is in #3', 'closes nothing'] })).toMatchObject({ notes: ['prefix #12', 'the fix is in #3', 'closes nothing'] })
})

test('a branch name never reads as an option', () => {
  for (const branch of ['--mirror', '--force', '--receive-pack=x', '-f', 'a..b', 'x.lock', 'feat/', 'a b']) {
    expect(isBranchName(branch)).toBe(false)
  }
  expect(isBranchName('feat/20/23-open-pr')).toBe(true)
})
