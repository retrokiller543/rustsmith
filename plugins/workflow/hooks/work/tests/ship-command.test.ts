import { expect, test } from 'claude-code/testing'

import type { Reachable } from '../forge'
import type { Origin } from '../origin'
import { cliName, createCommand, grantQuery, prUrl, pushArgv, sessionGrant, upstreamArgv } from '../ship/command'
import type { PullRequestDraft } from '../ship/model'

const GITHUB: Reachable = { kind: 'github' }
const FORGEJO: Reachable = { kind: 'forgejo', login: { name: 'cb', user: 'me' } }
const ORIGIN: Origin = { host: 'github.com', owner: 'acme', repo: 'app' }
const BRANCH = 'feat/42-tz'
const GRANT = `forge grant G1: open-pr on branch ${BRANCH} of github.com/acme/app, for this session`

function draft(overrides: Partial<PullRequestDraft> = {}): PullRequestDraft {
  return { base: 'master', branch: BRANCH, title: 'feat(x): y', body: 'B', isDraft: false, ...overrides }
}

test('push and cli names', () => {
  expect(pushArgv(BRANCH, 'abc123')).toEqual(['git', 'push', '--', 'origin', `abc123:refs/heads/${BRANCH}`])
  expect(upstreamArgv(BRANCH)).toEqual(['git', 'branch', `--set-upstream-to=origin/${BRANCH}`, BRANCH])
  expect(cliName('github')).toBe('gh')
  expect(cliName('forgejo')).toBe('tea')
})

test('gh and tea argv', () => {
  const ghArgv = [
    'gh',
    'pr',
    'create',
    '--repo',
    'github.com/acme/app',
    '--base=master',
    '--head=feat/42-tz',
    '--title=feat(x): y',
    '--body-file=-',
  ]
  const teaArgv = [
    'tea',
    'pulls',
    'create',
    '--login',
    'cb',
    '--repo',
    'acme/app',
    '--base=master',
    '--head=feat/42-tz',
    '--title=feat(x): y',
    '--description=B',
  ]

  expect(createCommand(GITHUB, ORIGIN, draft())).toEqual({ argv: ghArgv, stdin: 'B' })
  expect(createCommand(GITHUB, ORIGIN, draft({ isDraft: true }))).toEqual({ argv: [...ghArgv, '--draft'], stdin: 'B' })
  expect(createCommand(FORGEJO, ORIGIN, draft())).toEqual({ argv: teaArgv, stdin: null })
  expect(createCommand(FORGEJO, ORIGIN, draft({ isDraft: true }))).toEqual({
    argv: teaArgv.map(part => (part === '--title=feat(x): y' ? '--title=WIP: feat(x): y' : part)),
    stdin: null,
  })
})

test("an agent's text stays one argument", () => {
  const hostile = draft({ title: 'feat: x --repo=evil/app', body: '--draft\n; rm -rf ~' })
  const gh = createCommand(GITHUB, ORIGIN, hostile)
  const tea = createCommand(FORGEJO, ORIGIN, hostile)

  expect(gh.argv).toHaveLength(9)
  expect(gh.argv).toContain('--title=feat: x --repo=evil/app')
  expect(gh.stdin).toBe('--draft\n; rm -rf ~')
  expect(tea.argv.at(-1)).toBe('--description=--draft\n; rm -rf ~')
})

test('the grant query', () => {
  expect(grantQuery('github', '/w/t', 'master', BRANCH)).toBe(
    "cd '/w/t' && gh pr create --base 'master' --head 'feat/42-tz'",
  )
  expect(grantQuery('forgejo', '/w/t', 'master', BRANCH)).toBe(
    "cd '/w/t' && tea pulls create --base 'master' --head 'feat/42-tz'",
  )
  expect(grantQuery('github', '/w/t', 'master', "it's")).toBeNull()
  expect(grantQuery('github', '/w/t\nrm -rf ~', 'master', BRANCH)).toBeNull()
  expect(grantQuery('forgejo', '/w/t', 'ma\tster', BRANCH)).toBeNull()
})

test('only a session grant on the branch and the repository counts', () => {
  expect(sessionGrant(GRANT, BRANCH, ORIGIN)).toBe('G1')
  expect(sessionGrant(GRANT.replace('for this session', 'once'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(GRANT, 'feat/other', ORIGIN)).toBeNull()
  expect(sessionGrant(undefined, BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant('Bash(gh pr create:*)', BRANCH, ORIGIN)).toBeNull()
})

test('a session grant for another repository does not count', () => {
  expect(sessionGrant(GRANT.replace('acme/app', 'acme/other'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(GRANT.replace('github.com', 'git.example.com'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(GRANT.replace('github.com/acme/app', 'GitHub.com/ACME/App'), BRANCH, ORIGIN)).toBe('G1')
})

test('the link is read from either CLI', () => {
  expect(prUrl('https://github.com/acme/app/pull/7\n')).toBe('https://github.com/acme/app/pull/7')
  expect(
    prUrl('Creating pull request for feat/x into master in acme/app\n\nhttps://github.com/acme/app/pull/7\n'),
  ).toBe('https://github.com/acme/app/pull/7')
  expect(prUrl('#3 feat: x (open)\nhttps://codeberg.org/me/app/pulls/3\n')).toBe(
    'https://codeberg.org/me/app/pulls/3',
  )
  expect(prUrl('')).toBeNull()
  expect(prUrl('done')).toBeNull()
})
