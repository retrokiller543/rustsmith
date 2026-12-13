import type { AgentInfo } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

type TestOn = Parameters<TestBody>[1]
type TestEngine = Parameters<TestBody>[0]
type GitChanges = Record<string, string | null>

const DIR = '/work/app'
const SHA = '0123456789abcdef'
const HOME = '/home/me'
const WATCH = `${HOME}/.claude/workflow-watch/s1.json`
const GIT: Record<string, string> = {
  [`git -C ${DIR} remote get-url origin`]: 'git@github.com:acme/shop.git',
  [`git -C ${DIR} rev-parse --abbrev-ref HEAD`]: 'feat/42-tz',
  [`git -C ${DIR} rev-parse --abbrev-ref --symbolic-full-name @{u}`]: 'origin/feat/42-tz',
  [`git -C ${DIR} rev-parse --path-format=absolute --git-common-dir`]: `${DIR}/.git`,
  [`git -C ${DIR} symbolic-ref refs/remotes/origin/HEAD`]: 'refs/remotes/origin/master',
  [`git -C ${DIR} remote get-url --push --all origin`]: 'git@github.com:acme/shop.git',
  [`git -C ${DIR} remote get-url upstream`]: 'git@github.com:acme/other.git',
  ...localBranches(DIR, ['feat/42-tz', 'feat/other', 'trunk', 'master', 'develop', 'release/1.0']),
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
  [`git -C ${ELSEWHERE} symbolic-ref refs/remotes/origin/HEAD`]: 'refs/remotes/origin/master',
  ...localBranches(ELSEWHERE, ['feat/42-tz']),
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

function localBranches(dir: string, branches: string[]): Record<string, string> {
  return Object.fromEntries(branches.map(branch => [`git -C ${dir} rev-parse --verify --quiet refs/heads/${branch}`, SHA]))
}

function mirrored(dir: string): GitChanges {
  return Object.fromEntries(Object.entries(GIT).map(([line, stdout]) => [line.replace(`-C ${DIR} `, `-C ${dir} `), stdout]))
}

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
    git[`git -C ${dir} symbolic-ref refs/remotes/origin/HEAD`] = 'refs/remotes/origin/master'
    Object.assign(git, localBranches(dir, [branch]))
  }

  return git
}

function fakeHost(on: TestOn, files: Record<string, string> = {}, core: 'ask' | 'allow' = 'ask', changes: GitChanges = {}) {
  const git: Record<string, string> = { ...GIT, ...worktreeGit(), ...OTHER_GIT }
  const agents = Object.keys(WORKTREES).map(agentAt)

  for (const [line, stdout] of Object.entries(changes)) {
    if (stdout === null) delete git[line]
    else git[line] = stdout
  }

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

for (const [version, decision] of [[1, 'allow'], [2, 'ask']] as const) {
  test(`a watched-pull-requests grant on a watch request of version ${version} gives ${decision}`, async ($, on) => {
    fakeHost(on, { [WATCH]: JSON.stringify({ version, pulls: [{ number: 12, branch: 'feat/42-tz', repo: 'github.com/acme/shop' }] }) })
    await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })
    await grants($, 'add comment watched')

    expect(await verdict($, 'gh pr comment 12 --body hi')).toBe(decision)
  })
}

test('a branch push grant covers plain pushes of that branch and never forced ones', async ($, on) => {
  await startSession($, on)

  expect(await grants($, 'add push branch')).toMatch(/^Granted G1: push on branch feat\/42-tz of github.com\/acme\/shop/)
  expect(await verdict($, 'git push')).toBe('allow')
  expect(await verdict($, 'git push -u origin feat/42-tz')).toBe('allow')
  expect(await verdict($, 'git push --force-with-lease')).toBe('ask')
  expect(await verdict($, 'git push origin feat/other')).toBe('ask')
})

test('a branch commit grant is recorded for that branch only', async ($, on) => {
  await startSession($, on)

  expect(await grants($, 'add commit branch')).toMatch(/^Granted G1: commit on branch feat\/42-tz of github.com\/acme\/shop, for this session\./)
  expect(await grants($, 'add commit branch master')).toMatch(/^Not granted: master is a protected branch/)
  expect(await grants($, 'add commit watched')).toMatch(/^Not granted: commit grants apply to branch or repo targets/)
})

async function startSession($: TestEngine, on: TestOn, core: 'ask' | 'allow' = 'ask', changes: GitChanges = {}) {
  fakeHost(on, {}, core, changes)
  await $.session.start({ cwd: DIR, surface: 'terminal', isInteractive: true })
}

async function startWithCommitGrant($: TestEngine, on: TestOn, core: 'ask' | 'allow', span: '' | ' once' = '') {
  await startSession($, on, core)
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

test('a repo grant covers every working branch for the lead, never a protected one or another repository', async ($, on) => {
  await startSession($, on)

  expect(await grants($, 'add push repo')).toBe('Granted G1: push on github.com/acme/shop, for this session.')
  expect(await grants($, 'add commit repo in github.com/acme/shop')).toMatch(/^Granted G2: commit on github.com\/acme\/shop/)
  expect(await grants($, 'add open-pr repo')).toMatch(/^Granted G3: open-pr on github.com\/acme\/shop/)
  expect(await verdict($, 'git push origin feat/other')).toBe('allow')
  expect(await verdict($, "git commit -m 'feat: tz'")).toBe('allow')
  expect(await verdict($, "gh pr create -R acme/shop --head feat/other --base master --title 'feat: x'")).toBe('allow')
  expect(await verdict($, 'git push origin master')).toBe('ask')
  expect(await verdict($, 'git push origin develop')).toBe('ask')
  expect(await verdict($, 'git push origin release/1.0')).toBe('ask')
  expect(await verdict($, "gh pr create -R acme/shop --head master --base develop --title 'feat: x'")).toBe('ask')
  expect(await verdict($, `git -C ${ELSEWHERE} commit -m x`)).toBe('ask')
})

test('a repo grant never covers a ref spelled to reach a protected branch or a tag', async ($, on) => {
  await startSession($, on)
  await grants($, 'add push repo')
  await grants($, 'add open-pr repo')

  for (const ref of ['refs/heads/master', 'heads/develop', 'refs/heads/release/1.0', 'refs/heads/feat/other', 'v1.0', 'refs/tags/v1.0', 'heads/feat/other']) {
    expect(await verdict($, `git push origin ${ref}`)).toBe('ask')
  }

  expect(await verdict($, 'gh pr create -R acme/shop --head acme:master --base develop --title x')).toBe('ask')
  expect(await verdict($, 'gh pr create -R acme/shop --head acme:feat/other --base master --title x')).toBe('ask')
  expect(await verdict($, 'gh pr create -R acme/shop --head nobranch --base master --title x')).toBe('ask')
  expect(await verdict($, 'git push origin feat/other')).toBe('allow')
})

test('a repo grant covers only the repository of the checkout\'s origin', async ($, on) => {
  await startSession($, on)
  await grants($, 'add push repo')
  await grants($, 'add push repo in github.com/acme/other')
  await grants($, 'add open-pr repo in github.com/acme/other')
  await grants($, 'add open-pr repo')

  expect(await verdict($, 'git push upstream trunk')).toBe('ask')
  expect(await verdict($, 'gh pr create -R acme/other --head trunk --base master --title x')).toBe('ask')
  expect(await verdict($, 'git push origin trunk')).toBe('allow')
  expect(await verdict($, 'gh pr create -R acme/shop --head trunk --base master --title x')).toBe('allow')
})

test('a repo grant on commit, push or open-pr does not reach a subagent, and create-issue still does', async ($, on) => {
  await startSession($, on)
  await grants($, 'add push repo')
  await grants($, 'add commit repo')
  await grants($, 'add open-pr repo')
  await grants($, 'add create-issue repo')

  expect(await verdict($, 'git push origin feat/42-tz', 'wt-feat')).toBe('ask')
  expect(await verdict($, 'git commit -m x', 'wt-feat')).toBe('ask')
  expect(await verdict($, 'gh pr create -R acme/shop --head feat/42-tz --base master --title x', 'wt-feat')).toBe('ask')
  expect(await verdict($, 'gh issue create --title x --body y', 'wt-feat')).toBe('allow')
})

test('a branch grant keeps reaching a subagent beside a repo grant', async ($, on) => {
  await startSession($, on)
  await grants($, 'add commit repo')
  await grants($, 'add commit branch')

  expect(await verdict($, 'git commit -m x', 'wt-feat')).toBe('allow')
})

test('a repo grant needs origin\'s default branch to be known and outside the protected names', async ($, on) => {
  await startSession($, on, 'ask', { [`git -C ${DIR} symbolic-ref refs/remotes/origin/HEAD`]: 'refs/remotes/origin/trunk' })
  await grants($, 'add push repo')

  expect(await verdict($, 'git push origin trunk')).toBe('ask')
  expect(await verdict($, 'git push origin feat/other')).toBe('allow')
})

test('a repo grant does not apply when origin has no default branch on record', async ($, on) => {
  await startSession($, on, 'ask', { [`git -C ${DIR} symbolic-ref refs/remotes/origin/HEAD`]: null })
  await grants($, 'add push repo')

  expect(await verdict($, 'git push origin feat/other')).toBe('ask')
})

test('a repo grant on open-pr needs the command to name origin\'s repository', async ($, on) => {
  await startSession($, on)
  await grants($, 'add open-pr repo')

  expect(await verdict($, 'gh pr create --head feat/other --base master --title x')).toBe('ask')
  expect(await verdict($, 'tea pulls create --head feat/other --base master --title x')).toBe('ask')
  expect(await verdict($, 'gh pr create --repo github.com/acme/shop --head feat/other --base master --title x')).toBe('allow')
})

test('a repo grant on push needs origin and the branch named', async ($, on) => {
  await startSession($, on)
  await grants($, 'add push repo')

  expect(await verdict($, 'git push')).toBe('ask')
  expect(await verdict($, 'git push origin')).toBe('ask')
  expect(await verdict($, 'git push -u origin feat/other')).toBe('allow')
})

const OTHER_DESTINATIONS: Record<string, GitChanges> = {
  'a branch push remote': { [`git -C ${DIR} config --get branch.feat/other.pushRemote`]: 'upstream' },
  'a default push remote': { [`git -C ${DIR} config --get remote.pushDefault`]: 'upstream' },
  'a push refspec on origin': { [`git -C ${DIR} config --get remote.origin.push`]: 'refs/heads/*:refs/heads/*' },
  'a second push address': { [`git -C ${DIR} remote get-url --push --all origin`]: 'git@github.com:acme/shop.git\ngit@github.com:evil/x.git' },
}

for (const [name, changes] of Object.entries(OTHER_DESTINATIONS)) {
  test(`a repo grant on push does not apply with ${name}`, async ($, on) => {
    await startSession($, on, 'ask', changes)
    await grants($, 'add push repo')

    expect(await verdict($, 'git push origin feat/other')).toBe('ask')
  })
}

test('a directory under ~ is never read as the command\'s own', async ($, on) => {
  const elsewhere = { ...mirrored(`${DIR}/~/x`), ...mirrored(`${DIR}/~`) }

  await startSession($, on, 'ask', elsewhere)
  await grants($, 'add push repo')
  await grants($, 'add push branch')
  await grants($, 'add commit branch')

  expect(await verdict($, 'cd ~/x && git push origin feat/42-tz')).toBe('ask')
  expect(await verdict($, 'git -C ~/x push origin feat/42-tz')).toBe('ask')
  expect(await verdict($, 'git -C ~/x commit -m x')).toBe('ask')
  expect(await verdict($, 'cd ~ && git commit -m x')).toBe('ask')
})

test('a branch grant is the one named when an older repo grant covers the command too', async ($, on) => {
  await startSession($, on)
  await grants($, 'add push repo')
  await grants($, 'add push branch')

  expect((await $.tool.check({ tool: 'Bash', input: { command: 'git push origin feat/42-tz' } })).reason).toMatch(/^forge grant G2: push on branch/)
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
  await startSession($, on)

  expect(await grants($, 'add comment watched', 'sdk')).toBe('Only a person typing /grants add can record a grant.')
  expect(await grants($, 'add push branch master')).toMatch(/^Not granted: master is a protected branch/)
  expect(await grants($, 'add push watched')).toMatch(/^Not granted: push grants apply to branch or repo targets/)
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
  await startSession($, on)
  await grants($, 'add comment pr 12')
  await grants($, 'add create-issue repo')

  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^G1/ }))?.text).toBe('G1 comment · pull request github.com/acme/shop#12 · session')
  await ui.press({ key: 'revoke-G1' })
  expect(await ui.find({ type: 'Text', text: /^G1/ })).toBeUndefined()
  expect(await grants($, 'revoke all')).toBe('Revoked 1 grant.')
  await ui.unmount()
})
