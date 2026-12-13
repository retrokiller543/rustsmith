import { expect, test } from 'claude-code/testing'

import type { BranchPullRequest } from '../cli'
import type { Refusal, ShipFacts } from '../ship/model'
import { isProtected, openPullFor, refusals, refusalText } from '../ship/refusals'
import type { PullRequest } from '../state'

const GATE: NonNullable<ShipFacts['gate']> = {
  head: 'abc',
  fingerprint: 'f',
  tree: null,
  at: '',
  kind: 'code',
  issue: null,
  state: 'pass',
  rows: [],
  freshness: 'current',
}

const BASE: ShipFacts = {
  input: {
    worktree: '/w/t',
    title: 'Title',
    why: 'why',
    changes: [],
    criteria: [],
    notes: [],
    issues: { closes: [], refs: [] },
    base: 'master',
    isDraft: false,
  },
  worktree: '/w/t',
  branch: 'feat/42-tz',
  head: 'abc',
  defaultBranch: 'master',
  dirty: [],
  gate: GATE,
  review: null,
  origin: { host: 'github.com', owner: 'acme', repo: 'app' },
  pushOrigins: [{ host: 'github.com', owner: 'acme', repo: 'app' }],
  forge: { kind: 'github' },
  pulls: [],
  hasBase: true,
  numstat: '1\t0\tsrc/a.ts\n',
  ahead: 1,
  byImplementer: false,
}

function deferred(reason: string): NonNullable<ShipFacts['gate']>['rows'][number] {
  return { id: 'F2', rule: null, file: null, line: null, status: null, finding: 'f', disposition: 'deferred', reason, verification: null }
}

function reviewWith(tool: NonNullable<ShipFacts['review']>['tools'][number]): ShipFacts['review'] {
  return { version: 2, branch: 'feat/42-tz', head: 'abc', fingerprint: 'f', at: '', scope: 'working tree', verdict: 'clear', results: [], tools: [tool] }
}

function pull(number: number, state: PullRequest['state'], branch = 'feat/42-tz'): BranchPullRequest {
  return { branch, pullRequest: { number, state, comments: 0, commit: 'abc', url: `u${number}`, ci: null } }
}

function kindsOf(override: Partial<ShipFacts>): string[] {
  return refusals({ ...BASE, ...override }).map(refusal => refusal.kind)
}

const CASES: [Partial<ShipFacts>, string[]][] = [
  [{ byImplementer: true }, ['implementer']],
  [{ branch: 'main' }, ['protected-branch']],
  [{ branch: 'develop' }, ['protected-branch']],
  [{ branch: 'release/1.2' }, ['protected-branch']],
  [{ branch: 'trunk', defaultBranch: 'trunk' }, ['protected-branch']],
  [{ defaultBranch: null }, ['unknown-default']],
  [{ branch: 'main', defaultBranch: null }, ['protected-branch']],
  [{ dirty: ['src/a.ts'] }, ['dirty-tree']],
  [{ gate: null }, ['no-gate']],
  [{ gate: { ...GATE, kind: 'plan' } }, ['no-gate']],
  [{ gate: { ...GATE, state: 'blocked' } }, ['gate-not-passed']],
  [{ gate: { ...GATE, state: 'fixing', freshness: 'stale' } }, ['gate-not-passed']],
  [{ gate: { ...GATE, freshness: 'stale' } }, ['gate-not-current']],
  [{ forge: null, origin: { host: 'git.example.com', owner: 'acme', repo: 'app' }, pushOrigins: [{ host: 'git.example.com', owner: 'acme', repo: 'app' }] }, ['no-forge']],
  [{ pulls: { error: 'gh pr: exit 1' } }, ['forge-unreadable']],
  [{ pulls: [pull(5, 'open')] }, ['pr-exists']],
  [{ hasBase: false, numstat: null }, ['unknown-base']],
  [{ numstat: null }, ['diff-failed']],
  [{ branch: '--mirror' }, ['bad-branch']],
  [{ branch: '--receive-pack=x' }, ['bad-branch']],
  [{ pushOrigins: null }, ['push-elsewhere']],
  [{ pushOrigins: [] }, ['push-elsewhere']],
  [{ pushOrigins: [{ host: 'github.com', owner: 'acme', repo: 'other' }] }, ['push-elsewhere']],
  [{ pushOrigins: [{ host: 'evil.example', owner: 'acme', repo: 'app' }] }, ['push-elsewhere']],
  [{ pushOrigins: [{ host: 'github.com', owner: 'acme', repo: 'app' }, { host: 'evil.example', owner: 'acme', repo: 'app' }] }, ['push-elsewhere']],
  [{ gate: { ...GATE, rows: [deferred('Fixes #99')] } }, ['closing-text']],
  [{ review: reviewWith({ name: 'tsc', command: null, status: 'failed-to-run', text: 'closes owner/repo#3' }) }, ['closing-text']],
  [{ ahead: 0 }, ['no-commits']],
]

const TEXTS: [Refusal, string][] = [
  [{ kind: 'not-a-worktree', path: '/w/t' }, "/w/t is not inside a git worktree; pass the worktree's absolute path."],
  [{ kind: 'elsewhere', reason: 'the main checkout' }, 'the main checkout'],
  [{ kind: 'detached' }, 'The worktree is on a detached HEAD; check out a branch first.'],
  [{ kind: 'implementer' }, 'An implementer may not open a pull request; report back to the lead, who opens it.'],
  [{ kind: 'protected-branch', branch: 'main' }, 'main is a protected branch; open pull requests from a working branch (forge:git).'],
  [{ kind: 'unknown-default' }, 'The default branch of origin is not known here, so nobody can tell whether a branch is protected; run `git remote set-head origin --auto`.'],
  [{ kind: 'dirty-tree', files: ['src/a.ts'] }, 'The worktree has uncommitted changes (src/a.ts); commit them first: open_pr never commits.'],
  [
    { kind: 'no-gate' },
    'No gate written by the gate tool is recorded for this worktree (a gate.json written or edited by hand does not count); run workflow:review-gate first.',
  ],
  [{ kind: 'gate-not-passed', state: 'blocked' }, 'The gate is blocked, not pass; finish workflow:review-gate first.'],
  [
    { kind: 'gate-not-current', freshness: 'stale' },
    'The gate passed on other files than the worktree holds now; run workflow:review-gate again.',
  ],
  [
    { kind: 'gate-not-current', freshness: 'unknown' },
    'Whether the gate still matches the worktree could not be checked; run workflow:review-gate again.',
  ],
  [{ kind: 'no-forge', host: null }, 'The worktree has no origin remote to open a pull request on.'],
  [{ kind: 'no-forge', host: 'git.example.com' }, 'Neither gh nor tea is logged in to git.example.com.'],
  [{ kind: 'forge-unreadable', message: 'gh pr: exit 1' }, 'The open pull requests could not be read (gh pr: exit 1); try again.'],
  [{ kind: 'pr-exists', number: 5, url: 'u5' }, '#5 is already open for this branch: u5'],
  [{ kind: 'unknown-base', base: 'master' }, 'origin/master does not exist; push the base branch first or name another.'],
  [{ kind: 'bad-branch', branch: '--mirror' }, '--mirror is not a branch name open_pr can push; rename the branch (letters, digits, ., _, / and -, starting with a letter or digit).'],
  [{ kind: 'push-elsewhere', origin: 'github.com/acme/app', pushes: 'evil.example/acme/app' }, 'git pushes to evil.example/acme/app, not to github.com/acme/app; fix remote.origin.pushurl or url.<base>.pushInsteadOf first.'],
  [{ kind: 'push-elsewhere', origin: 'github.com/acme/app', pushes: null }, 'git pushes to an address that could not be read, not to github.com/acme/app; fix remote.origin.pushurl or url.<base>.pushInsteadOf first.'],
  [{ kind: 'closing-text', where: 'the deferred gate row F2', match: 'Fixes #99' }, 'the deferred gate row F2 says "Fixes #99", which would close an issue; reword it.'],
  [{ kind: 'diff-failed', base: 'master' }, 'git diff against origin/master failed; try again.'],
  [{ kind: 'no-commits', branch: 'feat/42-tz', base: 'master' }, 'feat/42-tz has no commits that origin/master lacks.'],
]

test('a clean, current, passing worktree is not refused', () => {
  expect(refusals(BASE)).toEqual([])
})

test('each reason is found alone', () => {
  expect(CASES.map(([override]) => kindsOf(override))).toEqual(CASES.map(([, kinds]) => kinds))
})

test('a branch is protected when it matches the pattern or is the default branch', () => {
  expect(isProtected('main', null)).toBe(true)
  expect(isProtected('release/1.2', 'trunk')).toBe(true)
  expect(isProtected('trunk', 'trunk')).toBe(true)
  expect(isProtected('Master', null)).toBe(true)
  expect(isProtected('Release/1.2', null)).toBe(true)
  expect(isProtected('Trunk', 'trunk')).toBe(true)
  expect(isProtected('releases', 'master')).toBe(false)
  expect(isProtected('feat/42-tz', 'master')).toBe(false)
})

test('a merged pull request or one on another branch does not refuse', () => {
  expect(kindsOf({ pulls: [pull(5, 'merged')] })).toEqual([])
  expect(kindsOf({ pulls: [pull(5, 'open', 'feat/other')] })).toEqual([])
})

test('an open pull request on the branch refuses with its number and url', () => {
  expect(refusals({ ...BASE, pulls: [pull(5, 'open')] })).toEqual([{ kind: 'pr-exists', number: 5, url: 'u5' }])
})

test('an unknown base refuses alone, whatever the commit count', () => {
  expect(kindsOf({ hasBase: false, numstat: null, ahead: 0 })).toEqual(['unknown-base'])
})

test('a failed diff on a known base refuses alone, whatever the commit count', () => {
  expect(kindsOf({ numstat: null, ahead: 0 })).toEqual(['diff-failed'])
})

test('a push address is compared without regard to case', () => {
  expect(kindsOf({ pushOrigins: [{ host: 'GitHub.com', owner: 'ACME', repo: 'App' }] })).toEqual([])
  expect(kindsOf({ pushOrigins: [{ host: 'github.com', owner: 'acme', repo: 'app' }, { host: 'GitHub.com', owner: 'Acme', repo: 'app' }] })).toEqual([])
})

test('a protected branch with dirty files is refused twice, in order', () => {
  expect(kindsOf({ branch: 'main', dirty: ['a'] })).toEqual(['protected-branch', 'dirty-tree'])
})

test('the newest open pull request of a branch is picked', () => {
  expect(openPullFor([pull(5, 'open'), pull(8, 'draft')], 'feat/42-tz')).toEqual({ number: 8, state: 'draft', comments: 0, commit: 'abc', url: 'u8', ci: null })
  expect(openPullFor([pull(5, 'closed')], 'feat/42-tz')).toBeNull()
})

test('each refusal reads as one sentence', () => {
  expect(TEXTS.map(([refusal]) => refusalText(refusal))).toEqual(TEXTS.map(([, text]) => text))
  expect(refusalText({ kind: 'dirty-tree', files: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).toBe(
    'The worktree has uncommitted changes (a, b, c, d, e and 2 more); commit them first: open_pr never commits.',
  )
  expect(refusalText({ kind: 'forge-unreadable', message: 'bad\nline' })).toBe('The open pull requests could not be read (bad line); try again.')
})
