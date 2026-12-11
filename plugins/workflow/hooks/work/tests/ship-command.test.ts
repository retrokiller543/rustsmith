import { expect, test } from 'claude-code/testing'

import type { Reachable } from '../forge'
import type { Origin } from '../origin'
import { cliName, createCommand, grantQuery, prUrl, pushArgv, sessionGrant, upstreamArgv } from '../ship/command'
import type { PullRequestDraft } from '../ship/model'
import { REPO_GRANT } from './open-pr-kit'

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

test('the grant query names the repository the created command targets', () => {
  expect(grantQuery('github', '/w/t', 'master', BRANCH, ORIGIN)).toBe(
    "cd '/w/t' && gh pr create --repo github.com/acme/app --base 'master' --head 'feat/42-tz'",
  )
  expect(grantQuery('forgejo', '/w/t', 'master', BRANCH, ORIGIN)).toBe(
    "cd '/w/t' && tea pulls create --repo acme/app --base 'master' --head 'feat/42-tz'",
  )
  expect(grantQuery('github', '/w/t', 'master', "it's", ORIGIN)).toBeNull()
  expect(grantQuery('github', '/w/t\nrm -rf ~', 'master', BRANCH, ORIGIN)).toBeNull()
  expect(grantQuery('forgejo', '/w/t', 'ma\tster', BRANCH, ORIGIN)).toBeNull()
  expect(grantQuery('github', '/w/t', 'master', BRANCH, { ...ORIGIN, repo: "a'b" })).toBeNull()
})

test('the grant query and the created command target the same repository', () => {
  for (const [forge, reachable] of [['github', GITHUB], ['forgejo', FORGEJO]] as const) {
    const created = createCommand(reachable, ORIGIN, draft()).argv
    const queried = grantQuery(forge, '/w/t', 'master', BRANCH, ORIGIN)?.split(' ')

    expect(queried?.[queried.indexOf('--repo') + 1]).toBe(created[created.indexOf('--repo') + 1])
  }
})

test('only a session grant on the branch and the repository counts', () => {
  expect(sessionGrant(GRANT, BRANCH, ORIGIN)).toBe('G1')
  expect(sessionGrant(GRANT.replace('for this session', 'once'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(GRANT, 'feat/other', ORIGIN)).toBeNull()
  expect(sessionGrant(undefined, BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant('Bash(gh pr create:*)', BRANCH, ORIGIN)).toBeNull()
})

test('a repo-wide session grant counts for its repository, as the forge plugin words it', () => {
  expect(sessionGrant(REPO_GRANT, BRANCH, ORIGIN)).toBe('G2')
  expect(sessionGrant(REPO_GRANT.replace('for this session', 'once'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(REPO_GRANT.replace('acme/app', 'acme/other'), BRANCH, ORIGIN)).toBeNull()
  expect(sessionGrant(REPO_GRANT.replace('github.com/acme/app', 'GitHub.com/ACME/App'), 'feat/any', ORIGIN)).toBe('G2')
  expect(sessionGrant(REPO_GRANT.replace('open-pr', 'push'), BRANCH, ORIGIN)).toBeNull()
})

test('a repo-wide grant counts for the lead only', () => {
  expect(sessionGrant(REPO_GRANT, BRANCH, ORIGIN, 'a1')).toBeNull()
  expect(sessionGrant(GRANT, BRANCH, ORIGIN, 'a1')).toBe('G1')
  expect(sessionGrant(GRANT, 'feat/other', ORIGIN, 'a1')).toBeNull()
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
