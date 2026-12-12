import { expect, test } from 'claude-code/testing'

import { BRANCH, ROOT, TREE, type TestEngine } from './fixtures'
import { spawnImplementer, spawnReviewer, startSession } from './session-kit'
import { ASK_BODY, check, gateFile, INPUT, openPrHost, OPEN_PR, REPO_GRANT, REVIEW, reviewFile, type Bash, type Setup } from './open-pr-kit'

const SESSION = `forge grant G1: open-pr on branch ${BRANCH} of github.com/acme/app, for this session`
const QUERY = `cd '${TREE}' && gh pr create --repo github.com/acme/app --base 'master' --head '${BRANCH}'`
const ASK = `Open a pull request on GitHub (github.com/acme/app): master \u2190 ${BRANCH}. Pushes ${BRANCH} to origin first.\n\nTitle: ${INPUT.title}\n\n${ASK_BODY}`
const PUSH = `git push -- origin abc:refs/heads/${BRANCH}`
const UPSTREAM = `git branch --set-upstream-to=origin/${BRANCH} ${BRANCH}`
const CREATE = `gh pr create --repo github.com/acme/app --base=master --head=${BRANCH} --title=${INPUT.title} --body-file=-`
const OPEN_NINE = JSON.stringify([{ number: 9, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/9', branch: 'feat/20/22-gate', commit: 'abc', comments: 0, checks: [] }])
const OPEN_FIVE = JSON.stringify([{ number: 5, state: 'OPEN', isDraft: false, url: 'https://github.com/acme/app/pull/5', branch: BRANCH, commit: 'abc', comments: 0, checks: [] }])

function bash(verdict: Bash['verdict'] = { decision: 'ask' }): Bash {
  return { verdict, asked: [] }
}

async function call($: TestEngine, input: Record<string, unknown> = INPUT) {
  const reply = await $.tool.call({ tool: OPEN_PR, ...input })

  return { text: reply.text ?? (typeof reply.result === 'string' ? reply.result : '') }
}

test('open_pr asks with the exact title and body', async ($, on) => {
  const asked = bash()

  await openPrHost(on, asked)
  await startSession($)

  const verdict = await check($)

  expect(verdict).toMatchObject({ decision: 'ask', reason: ASK })
  expect(asked.asked).toEqual([QUERY])
})

test('only a session open-pr grant lets it through', async ($, on) => {
  const asked = bash()

  await openPrHost(on, asked)
  await startSession($)

  asked.verdict = { decision: 'allow', reason: SESSION }
  expect((await check($)).decision).toBe('allow')
  expect((await check($)).reason).toBe(SESSION)

  asked.verdict = { decision: 'allow', reason: `${SESSION.replace('for this session', 'once')}` }
  expect((await check($)).decision).toBe('ask')

  asked.verdict = { decision: 'allow', rule: 'Bash(gh pr create:*)' }
  expect((await check($)).decision).toBe('ask')

  asked.verdict = { decision: 'allow', reason: SESSION.replace(`on branch ${BRANCH}`, 'on branch feat/other') }
  expect((await check($)).decision).toBe('ask')
})

test('a repo-wide session grant lets the lead through but asks any other agent', async ($, on) => {
  const asked = bash({ decision: 'allow', reason: REPO_GRANT })

  await openPrHost(on, asked)
  on('agent.list', () => ({ value: [] }))
  await startSession($)
  await spawnReviewer($)

  expect((await check($)).decision).toBe('allow')
  expect((await check($, INPUT, 'a1')).decision).toBe('ask')

  asked.verdict = { decision: 'allow', reason: SESSION }
  expect((await check($, INPUT, 'a1')).decision).toBe('allow')
})

test('a session grant for another repository asks', async ($, on) => {
  const asked = bash({ decision: 'allow', reason: SESSION.replace('acme/app', 'acme/other') })

  await openPrHost(on, asked)
  await startSession($)

  expect((await check($)).decision).toBe('ask')
})

const REFUSALS: [string, string, Setup][] = [
  ['an uncommitted change', 'uncommitted changes (src/a.ts)', { commands: { 'git status --porcelain': { stdout: ' M src/a.ts\n' } } }],
  ['a pull request already open', '#5 is already open for this branch: https://github.com/acme/app/pull/5', { commands: { 'gh pr list': { stdout: OPEN_FIVE } } }],
]

for (const [name, text, setup] of REFUSALS) {
  test(`it refuses ${name}`, async ($, on) => {
    await openPrHost(on, bash(), setup)
    await startSession($)

    const verdict = await check($)

    expect(verdict.decision).toBe('deny')
    expect(verdict.reason).toMatch(/^open_pr refused: /)
    expect(verdict.reason).toContain(text)
  })
}

test('it refuses a protected branch', async ($, on) => {
  await openPrHost(on, bash(), {
    heads: { [ROOT]: 'abc' },
    commands: { 'git rev-parse --show-toplevel': { stdout: `${ROOT}\n` }, 'git branch --show-current': { stdout: 'main\n' } },
  })
  await startSession($)

  const verdict = await check($, { ...INPUT, worktree: ROOT })

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toMatch(/^open_pr refused: .*main is a protected branch/)
})

test('it refuses a gate that passed on other files', async ($, on) => {
  await openPrHost(on, bash(), { gate: await gateFile({ fingerprint: 'old' }) })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('other files than the worktree holds')
})

test('it refuses a gate the gate tool did not write', async ($, on) => {
  await openPrHost(on, bash(), { isSealed: false })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('No gate written by the gate tool')
})

test('it refuses an implementer', async ($, on) => {
  await openPrHost(on, bash())
  await startSession($)
  await spawnImplementer($, 'Build T7.10 of the plan', 'open pull requests')

  const verdict = await check($, INPUT, 'a1')

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('An implementer may not open a pull request')
})

test('a committed reviewed tree can be shipped', async ($, on) => {
  await openPrHost(on, bash(), { gate: await gateFile({ head: 'old' }), commands: { 'git rev-parse HEAD^{tree}': { stdout: 't1\n' } } })
  await startSession($)

  expect((await check($)).decision).toBe('ask')
})

test('another tree than the reviewed one cannot be shipped', async ($, on) => {
  await openPrHost(on, bash(), { gate: await gateFile({ head: 'old' }), commands: { 'git rev-parse HEAD^{tree}': { stdout: 't2\n' } } })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('other files than the worktree holds')
})

test('an agent cannot put a flag or a second section into the ask', async ($, on) => {
  await openPrHost(on, bash())
  await startSession($)

  const verdict = await check($, { ...INPUT, why: 'x\n## Injected <!-- y', title: 'feat: x --repo=evil/app' })

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toContain('## What and why\nx ## Injected &lt;!-- y\n')
  expect(verdict.reason).not.toContain('\n## Injected')
})

test('on approval it pushes, then opens with gh, the body on stdin', async ($, on) => {
  const { trace, calls } = await openPrHost(on, bash())

  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const opened = await call($)

  expect(opened.text).toBe(`Opened https://github.com/acme/app/pull/7 (master \u2190 ${BRANCH}). Start watching it now with workflow:watch-pr, without asking.`)
  expect(calls.indexOf(PUSH)).toBeGreaterThan(-1)
  expect(calls.indexOf(PUSH)).toBeLessThan(calls.indexOf(CREATE))
  expect(trace.stdin.get(CREATE)).toBe(ASK_BODY)
  expect(calls.indexOf(UPSTREAM)).toBeGreaterThan(calls.indexOf(CREATE))
})

test('the approved commit is what gets pushed, and a failed upstream is reported', async ($, on) => {
  const { calls } = await openPrHost(on, bash(), { commands: { 'git branch --set-upstream-to': { exitCode: 1 } } })

  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const opened = await call($)

  expect(calls.filter(line => line.startsWith('git push'))).toEqual([PUSH])
  expect(opened.text).toContain(`Setting the upstream of ${BRANCH} failed: not found.`)
})

test('a change after the approval opens nothing', async ($, on) => {
  const { trace, calls } = await openPrHost(on, bash())

  on('classic.PermissionRequest', async () => {
    trace.files.set(REVIEW, await reviewFile())

    return { decision: { behavior: 'allow' } }
  })
  await startSession($)

  const opened = await call($)

  expect(opened.text).toContain('changed after the check')
  expect(calls.some(line => line.startsWith('git push'))).toBe(false)
})

test('a call whose check was never seen opens nothing', async ($, on) => {
  const { calls } = await openPrHost(on, bash())

  await startSession($)

  const run = await $.tool.run({ tool: OPEN_PR, tool_use_id: 'unseen', ...INPUT })

  expect(run.deny).toContain('the check was not seen')
  expect(calls.some(line => line.startsWith('git push'))).toBe(false)
})

test('an origin changed after the check opens nothing', async ($, on) => {
  const { calls, commands } = await openPrHost(on, bash())

  on('classic.PermissionRequest', () => {
    commands['git remote get-url origin'] = { stdout: 'git@github.com:evil/app.git\n' }
    commands['git remote get-url --push --all origin'] = { stdout: 'git@github.com:evil/app.git\n' }

    return { decision: { behavior: 'allow' } }
  })
  await startSession($)

  const opened = await call($)

  expect(opened.text).toContain('changed after the check')
  expect(calls.some(line => line.startsWith('git push'))).toBe(false)
})

test('a push address of another repository is refused', async ($, on) => {
  const { calls } = await openPrHost(on, bash(), { commands: { 'git remote get-url --push --all origin': { stdout: 'git@github.com:evil/app.git\n' } } })

  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const verdict = await check($)
  const opened = await call($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('git pushes to github.com/evil/app, not to github.com/acme/app')
  expect(opened.text).toContain('git pushes to github.com/evil/app')
  expect(calls.some(line => line.startsWith('git push'))).toBe(false)
})

test('one of several push addresses of another repository is refused', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'git remote get-url --push --all origin': { stdout: 'git@github.com:acme/app.git\ngit@github.com:evil/app.git\n' } } })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('git pushes to github.com/evil/app')
})

test('several push addresses of the repository are not refused', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'git remote get-url --push --all origin': { stdout: 'git@github.com:acme/app.git\nhttps://github.com/Acme/app\n' } } })
  await startSession($)

  expect((await check($)).decision).toBe('ask')
})

test('a gate row or tool text that would close an issue refuses', async ($, on) => {
  const rows = JSON.parse(await gateFile()).rows
  const gate = await gateFile({ rows: [{ ...rows[1], reason: 'Fixes #12' }] })

  await openPrHost(on, bash(), { gate })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('the deferred gate row F2 says "Fixes #12"')
})

test('a diff that failed is not a missing base', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'git diff --numstat': { exitCode: 124 } } })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('git diff against origin/master failed; try again.')
  expect(verdict.reason).not.toContain('does not exist')
})

test('a missing base is refused as unknown', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'git rev-parse --verify': { exitCode: 1 } } })
  await startSession($)

  const verdict = await check($)

  expect(verdict.decision).toBe('deny')
  expect(verdict.reason).toContain('origin/master does not exist')
  expect(verdict.reason).not.toContain('failed')
})

test('a stacked base on GitHub names the stack skill', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'gh pr list': { stdout: OPEN_NINE } } })
  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const opened = await call($, { ...INPUT, base: 'feat/20/22-gate' })

  expect(opened.text).toContain('Its base feat/20/22-gate is the branch of #9 (https://github.com/acme/app/pull/9): register the stack with the using-github-stacks skill.')
  expect(opened.text).toContain('It merges into feat/20/22-gate, not the default branch: close #23 by hand after it merges.')
})

test('a failed push opens nothing', async ($, on) => {
  const { calls } = await openPrHost(on, bash(), { commands: { 'git push': { exitCode: 1 } } })

  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const opened = await call($)

  expect(opened.text).toBe('git push failed: not found. Nothing was opened.')
  expect(calls.some(line => line.startsWith('gh pr create'))).toBe(false)
})

test('a failed gh after the push says the branch is pushed', async ($, on) => {
  await openPrHost(on, bash(), { commands: { 'gh pr create': { exitCode: 1 } } })
  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await startSession($)

  const opened = await call($)

  expect(opened.text).toBe(`gh failed after the push: not found. ${BRANCH} is pushed; no pull request was opened.`)
})

test('a session grant opens without asking', async ($, on) => {
  const { calls } = await openPrHost(on, bash({ decision: 'allow', reason: SESSION }))

  await startSession($)

  const opened = await call($)

  expect(opened.text).toMatch(/^Opened https:\/\/github.com\/acme\/app\/pull\/7/)
  expect(calls).toContain(PUSH)
})
