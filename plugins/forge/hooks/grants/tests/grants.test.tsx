import type { AgentInfo } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

type TestOn = Parameters<TestBody>[1]
type TestEngine = Parameters<TestBody>[0]

const DIR = '/work/app'
const HOME = '/home/me'
const WATCH = `${HOME}/.claude/workflow-watch/s1.json`
const GIT: Record<string, string> = {
  [`git -C ${DIR} remote get-url origin`]: 'git@github.com:acme/shop.git',
  [`git -C ${DIR} rev-parse --abbrev-ref HEAD`]: 'feat/42-tz',
  [`git -C ${DIR} rev-parse --abbrev-ref --symbolic-full-name @{u}`]: 'origin/feat/42-tz',
  [`git -C ${DIR} rev-parse --path-format=absolute --git-common-dir`]: `${DIR}/.git`,
  [`git -C ${DIR} symbolic-ref --short refs/remotes/origin/HEAD`]: 'origin/master',
}
const SUBDIR = `${DIR}/src`
const WORKTREES = {
  '/work/wt-master': 'master',
  '/work/wt-feat': 'feat/42-tz',
  [SUBDIR]: 'feat/42-tz',
}
const ELSEWHERE = '/elsewhere'
const OTHER_GIT: Record<string, string> = {
  [`git -C ${ELSEWHERE} remote get-url origin`]: 'git@github.com:acme/shop.git',
  [`git -C ${ELSEWHERE} rev-parse --abbrev-ref HEAD`]: 'feat/42-tz',
  [`git -C ${ELSEWHERE} rev-parse --path-format=absolute --git-common-dir`]: `${ELSEWHERE}/.git`,
  [`git -C ${ELSEWHERE} symbolic-ref --short refs/remotes/origin/HEAD`]: 'origin/master',
}
const PANE = {
  plugin: 'forge',
  component: 'Pane',
  requestId: 'forge-grants',
  surface: 'terminal',
  props: {
    title: 'Grants',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

function agentAt(cwd: string): AgentInfo {
  return {
    id: cwd.replace('/work/', ''),
    type: 'general-purpose',
    description: 'work',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'work',
    startTime: 1_000,
    cwd,
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
  }
}

function worktreeGit(): Record<string, string> {
  const git: Record<string, string> = {}

  for (const [dir, branch] of Object.entries(WORKTREES)) {
    git[`git -C ${dir} remote get-url origin`] = 'git@github.com:acme/shop.git'
    git[`git -C ${dir} rev-parse --abbrev-ref HEAD`] = branch
    git[`git -C ${dir} rev-parse --path-format=absolute --git-common-dir`] = `${DIR}/.git`
    git[`git -C ${dir} symbolic-ref --short refs/remotes/origin/HEAD`] = 'origin/master'
  }

  return git
}

function fakeHost(on: TestOn, files: Record<string, string> = {}, core: 'ask' | 'allow' = 'ask') {
  const git = { ...GIT, ...worktreeGit(), ...OTHER_GIT }
  const agents = Object.keys(WORKTREES).map(agentAt)

  on('command.register', () => ({ value: { command: 'grants' } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__forge__${e.name}` } }))
  on('command.run', () => ({ text: '' }))
  on('ui.status', () => ({ value: undefined }))
  mock.clock(on, { now: 1_000 })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: DIR }))
  on('agent.list', () => ({ value: agents }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.check', () => ({ decision: core }))
  on('fs.read', (_, e) => {
    const text = files[e.path]

    if (text === undefined) throw new Error(`no file ${e.path}`)

    return { value: text }
  })
  on('process.run', (_, e) => {
    const stdout = git[e.argv.join(' ')]

    return {
      value: {
        exitCode: stdout === undefined ? 1 : 0,
        stdout: stdout ?? '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
}

async function grants($: TestEngine, args: string, kind: 'composer' | 'sdk' = 'composer') {
  const ran = await $.command.run({
    command: 'grants',
    args,
    origin: { kind },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return ran.text ?? ''
}

async function verdict($: TestEngine, command: string, agentId?: string) {
  return (await $.tool.check({ tool: 'Bash', input: { command }, agentId })).decision
}

test('a watched-pull-requests grant lets replies through on those pull requests only', async ($, on) => {
  fakeHost(on, { [WATCH]: JSON.stringify({ pulls: [{ number: 12, branch: 'feat/42-tz', repo: 'github.com/acme/shop' }] }) })
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })

  expect(await verdict($, 'gh pr comment 12 --body hi')).toBe('ask')
  expect(await grants($, 'add comment watched')).toBe('Granted G1: comment on every pull request this session watches, for this session.')
  expect(await verdict($, 'gh pr comment 12 --body hi')).toBe('allow')
  expect(await verdict($, 'gh api repos/acme/shop/pulls/12/comments/7/replies -f body=done')).toBe('allow')
  expect(await verdict($, 'gh pr comment 13 --body hi')).toBe('ask')
  expect(await verdict($, 'gh pr merge 12')).toBe('ask')
})

test('a branch push grant covers plain pushes of that branch and never forced ones', async ($, on) => {
  fakeHost(on)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })

  expect(await grants($, 'add push branch')).toMatch(/^Granted G1: push on branch feat\/42-tz of github.com\/acme\/shop/)
  expect(await verdict($, 'git push')).toBe('allow')
  expect(await verdict($, 'git push -u origin feat/42-tz')).toBe('allow')
  expect(await verdict($, 'git push --force-with-lease')).toBe('ask')
  expect(await verdict($, 'git push origin feat/other')).toBe('ask')
})

test('a branch commit grant is recorded for that branch only', async ($, on) => {
  fakeHost(on)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })

  expect(await grants($, 'add commit branch')).toMatch(/^Granted G1: commit on branch feat\/42-tz of github.com\/acme\/shop, for this session\./)
  expect(await grants($, 'add commit branch master')).toMatch(/^Not granted: master is a protected branch/)
  expect(await grants($, 'add commit repo')).toMatch(/^Not granted: commit grants apply to branch targets/)
})

async function startWithCommitGrant($: TestEngine, on: TestOn, core: 'ask' | 'allow', span: '' | ' once' = '') {
  fakeHost(on, {}, core)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })
  await grants($, `add commit branch${span}`)
}

test('a branch commit grant lets plain commits through when the core asks', async ($, on) => {
  await startWithCommitGrant($, on, 'ask')

  expect(await verdict($, "git commit -m 'feat: tz'")).toBe('allow')
  expect(await verdict($, 'git commit --amend -m x')).toBe('ask')
  expect(await verdict($, 'git commit -m x && git push')).toBe('ask')
})

test('a branch commit grant answers commits the core already allows, with its reason', async ($, on) => {
  await startWithCommitGrant($, on, 'allow')

  expect(await $.tool.check({ tool: 'Bash', input: { command: 'git commit -m wip' } })).toEqual({
    decision: 'allow',
    reason: 'forge grant G1: commit on branch feat/42-tz of github.com/acme/shop, for this session',
  })
  expect((await $.tool.check({ tool: 'Bash', input: { command: 'git status' } })).reason).toBeUndefined()
})

test('a branch commit grant lets a subagent commit only on its own worktree of that branch', async ($, on) => {
  await startWithCommitGrant($, on, 'ask')

  expect(await verdict($, 'git commit -m x', 'wt-feat')).toBe('allow')
  expect(await verdict($, 'git commit -m x', 'wt-master')).toBe('ask')
  expect(await verdict($, 'git commit -m x', 'unlisted')).toBe('ask')
})

test('a branch commit grant covers a command run from a subdirectory of the checkout', async ($, on) => {
  await startWithCommitGrant($, on, 'ask')

  expect(await verdict($, `cd ${SUBDIR} && git commit -m x`)).toBe('allow')
  expect(await verdict($, `git -C ${SUBDIR} commit -m x`)).toBe('allow')
})

test('a branch commit grant never reaches a command aimed at another repository', async ($, on) => {
  await startWithCommitGrant($, on, 'ask')

  expect(await verdict($, `git -C ${ELSEWHERE} commit -m x`)).toBe('ask')
  expect(await verdict($, `cd ${ELSEWHERE} && git commit -m x`)).toBe('ask')
})

test('a single-use grant is kept for a command that asks', async ($, on) => {
  await startWithCommitGrant($, on, 'allow', ' once')

  expect(await $.tool.check({ tool: 'Bash', input: { command: 'git commit -m x' } })).toEqual({ decision: 'allow' })
  expect(await grants($, 'revoke G1')).toBe('Revoked 1 grant.')
})

test('a single-use grant is spent on a command that asks', async ($, on) => {
  await startWithCommitGrant($, on, 'ask', ' once')

  expect((await $.tool.check({ tool: 'Bash', input: { command: 'git commit -m x' }, tool_use_id: 't1' })).reason).toMatch(/^forge grant G1/)
  expect(await grants($, 'revoke G1')).toBe('No grant revoked.')
})

test('only the person records grants, and never on the default branch', async ($, on) => {
  fakeHost(on)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })

  expect(await grants($, 'add comment watched', 'sdk')).toBe('Only a person typing /grants add can record a grant.')
  expect(await grants($, 'add push branch master')).toMatch(/^Not granted: master is a protected branch/)
  expect(await grants($, 'add push repo')).toMatch(/^Not granted: push grants apply to branch targets/)
  expect(await grants($, 'add merge pr 12')).toMatch(/^Not granted: action must be one of/)
})

// The engine accepts only a string, an array or nothing as the `result` of a plugin's tool, which the
// test engine does not check.
test('the grant tools answer with text', async ($, on) => {
  fakeHost(on)
  on('classic.PermissionRequest', () => ({ decision: { behavior: 'allow' } }))
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })

  const granted = await $.tool.call({ tool: 'mcp__forge__grant', action: 'comment', target: 'pr', number: 12, note: 'reply on 12' })
  const listed = await $.tool.call({ tool: 'mcp__forge__grants' })

  expect(granted.result).toMatch(/^Granted G1: comment on /)
  expect(listed.result).toMatch(/G1/)
  expect(typeof listed.result).toBe('string')
})

test('the pane lists grants and revokes one on a press', async ($, on) => {
  fakeHost(on)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })
  await grants($, 'add comment pr 12')
  await grants($, 'add create-issue repo')

  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^G1/ }))?.text).toBe('G1 comment · pull request github.com/acme/shop#12 · session')
  await ui.press({ key: 'revoke-G1' })
  expect(await ui.find({ type: 'Text', text: /^G1/ })).toBeUndefined()
  expect(await grants($, 'revoke all')).toBe('Revoked 1 grant.')
  await ui.unmount()
})
