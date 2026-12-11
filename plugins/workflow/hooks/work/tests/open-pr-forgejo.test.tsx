import { expect, test } from 'claude-code/testing'

import { BRANCH } from './fixtures'
import { startSession } from './session-kit'
import { check, INPUT, openPrHost, OPEN_PR } from './open-pr-kit'

const LOGINS = JSON.stringify([{ name: 'cb', url: 'https://codeberg.org', user: 'me' }])
const TITLE = 'WIP: feat(workflow): open pull requests in one step'
const CREATE = `tea pulls create --login cb --repo me/app --base=master --head=${BRANCH} --title=${TITLE} --description=## What and why`
const COMMANDS = {
  'git remote get-url origin': { stdout: 'git@codeberg.org:me/app.git\n' },
  'git remote get-url --push --all origin': { stdout: 'git@codeberg.org:me/app.git\n' },
  'gh auth status': { exitCode: 1 },
  'tea logins list': { stdout: LOGINS },
  'tea api': { stdout: '[]' },
  'tea pulls create': { stdout: 'https://codeberg.org/me/app/pulls/3\n' },
}

test('a draft on Forgejo is shown and opened as WIP through tea', async ($, on) => {
  const { calls } = await openPrHost(on, { verdict: { decision: 'ask' }, asked: [] }, { commands: COMMANDS })

  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const asked = await check($, { ...INPUT, draft: true })
  const opened = await $.tool.call({ tool: OPEN_PR, ...INPUT, draft: true })

  expect(asked.decision).toBe('ask')
  expect(asked.reason).toMatch(/^Open a draft pull request on Forgejo \(codeberg.org\/me\/app, tea login cb\):/)
  expect(asked.reason).toContain('(codeberg.org/me/app, tea login cb)')
  expect(asked.reason).toContain(`Title: ${TITLE}`)
  expect(typeof opened.result === 'string' ? opened.result : '').toMatch(/^Opened https:\/\/codeberg.org\/me\/app\/pulls\/3 \(master \u2190 feat\/42-tz, draft\)\./)
  expect(calls.some(line => line.startsWith(CREATE))).toBe(true)
  expect(calls.indexOf(`git push -- origin abc:refs/heads/${BRANCH}`)).toBeLessThan(calls.findIndex(line => line.startsWith('tea pulls create')))
})
