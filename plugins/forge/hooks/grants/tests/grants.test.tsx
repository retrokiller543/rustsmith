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
  [`git -C ${DIR} symbolic-ref --short refs/remotes/origin/HEAD`]: 'origin/master',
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

function fakeHost(on: TestOn, files: Record<string, string> = {}) {
  on('command.register', () => ({ value: { command: 'grants' } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__forge__${e.name}` } }))
  on('command.run', () => ({ text: '' }))
  on('ui.status', () => ({ value: undefined }))
  mock.clock(on, { now: 1_000 })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: DIR }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.check', () => ({ decision: 'ask' }))
  on('fs.read', (_, e) => {
    const text = files[e.path]

    if (text === undefined) throw new Error(`no file ${e.path}`)

    return { value: text }
  })
  on('process.run', (_, e) => {
    const stdout = GIT[e.argv.join(' ')]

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

async function verdict($: TestEngine, command: string) {
  return (await $.tool.check({ tool: 'Bash', input: { command } })).decision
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
