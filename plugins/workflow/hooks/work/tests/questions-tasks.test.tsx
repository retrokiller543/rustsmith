import { expect, test } from 'claude-code/testing'

import { COMMON_DIR, EXCLUDE, fakeHost, ROOT, TREE } from './fixtures'
import { startSession } from './session-kit'
import { ask, openInbox, shownText, titles } from './inbox-kit'
import { HOST, QUESTIONS } from './questions-kit'

const FOLDER = `${TREE}/.tasks`
const GONE = `${FOLDER}/gone+branch`
const LISTING = 'git for-each-ref --format=%(refname:lstrip=2) refs/heads'
const SHORT_LISTING = 'git for-each-ref --format=%(refname:short) refs/heads'
const KEPT = '# Questions\n\n## Open questions\n\n- **Q1** (asked 2026-12-10): Kept?\n'

function swept(extra: Record<string, string> = {}) {
  return {
    ...HOST,
    commands: { ...HOST.commands, [LISTING]: { stdout: 'main\nfeat/42-tz\n' } },
    dirs: { [FOLDER]: ['feat+42-tz', 'gone+branch', 'detached'] },
    files: {
      [QUESTIONS]: KEPT,
      [`${GONE}/questions.md`]: KEPT,
      [`${GONE}/gate.json`]: '{}',
      [`${FOLDER}/detached/questions.md`]: KEPT,
      ...extra,
    },
  }
}

test('a question asked on a branch is written under .tasks and .tasks is added to info/exclude', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, files: { [EXCLUDE]: '# excludes\n' } })

  await startSession($)
  await ask($, 'Ship it?', { worktree: TREE })

  expect(trace.files.get(`${TREE}/.tasks/feat+42-tz/questions.md`)).toContain('- **Q1** (asked 1970-01-01): Ship it?')
  expect(trace.files.get(EXCLUDE)).toBe('# excludes\n/.tasks/\n')
  expect([...trace.files.keys()].filter(path => path.includes('/docs/'))).toEqual([])
})

test('a failing exclude leaves the question not saved, with the cause', async ($, on) => {
  const trace = fakeHost(on, { commands: { ...HOST.commands, [COMMON_DIR]: { exitCode: 128 } } })

  await startSession($)

  const asked = await ask($, 'Ship it?', { worktree: TREE })
  const ui = await openInbox($)

  expect(asked.result).toContain(`not saved: git could not name the common directory of ${TREE}`)
  expect(await shownText(ui)).toContain('not saved: ')
  expect(trace.files.has(QUESTIONS)).toBe(false)
  await ui.unmount()
})

test('a question in a detached checkout is not saved', async ($, on) => {
  const trace = fakeHost(on, { ...HOST, detachedRoot: true })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  const asked = await ask($, 'Ship it?', { worktree: ROOT })

  expect(asked.result).toContain('not saved')
  expect([...trace.files.keys()].filter(path => path.endsWith('questions.md'))).toEqual([])
})

test('the questions of a gone branch are removed, and nothing else in .tasks', async ($, on) => {
  const trace = fakeHost(on, swept())

  await startSession($)

  const ui = await openInbox($)

  expect(trace.files.has(`${GONE}/questions.md`)).toBe(false)
  expect(trace.files.has(`${GONE}/gate.json`)).toBe(true)
  expect(trace.files.has(QUESTIONS)).toBe(true)
  expect(trace.files.has(`${FOLDER}/detached/questions.md`)).toBe(true)
  expect(await titles(ui)).toEqual(['Q1 Kept?'])
  await ui.unmount()
})

test('the questions of a branch whose name a tag shares are kept', async ($, on) => {
  const host = swept({ [`${FOLDER}/v1/questions.md`]: KEPT })
  const trace = fakeHost(on, {
    ...host,
    commands: { ...host.commands, [LISTING]: { stdout: 'main\nfeat/42-tz\nv1\n' }, [SHORT_LISTING]: { stdout: 'main\nfeat/42-tz\nheads/v1\n' } },
    dirs: { [FOLDER]: ['feat+42-tz', 'v1'] },
  })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.has(`${FOLDER}/v1/questions.md`)).toBe(true)
})

test('a .tasks folder that cannot be listed removes nothing and tells the person', async ($, on) => {
  const trace = fakeHost(on, { ...swept(), unlistable: [FOLDER] })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.has(`${GONE}/questions.md`)).toBe(true)
  expect(trace.toasts.filter(toast => toast.includes('not removed'))).toHaveLength(1)
})

test('the branch of a checkout is kept although the branch listing leaves it out', async ($, on) => {
  const host = swept()
  const trace = fakeHost(on, { ...host, commands: { ...host.commands, [LISTING]: { stdout: 'main\n' } } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.has(QUESTIONS)).toBe(true)
  expect(trace.files.has(`${GONE}/questions.md`)).toBe(false)
})

test('the cleanup runs once per checkout and session', async ($, on) => {
  const calls: string[] = []

  fakeHost(on, swept(), calls)
  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await openInbox($).then(ui => ui.unmount())

  expect(calls.filter(call => call === LISTING)).toHaveLength(1)
})

test('a branch list that fails removes nothing and tells the person once', async ($, on) => {
  const host = swept()
  const trace = fakeHost(on, { ...host, commands: { ...host.commands, [LISTING]: { exitCode: 128 } } })

  await startSession($)
  await openInbox($).then(ui => ui.unmount())
  await openInbox($).then(ui => ui.unmount())

  expect(trace.files.has(`${GONE}/questions.md`)).toBe(true)
  expect(trace.toasts.filter(toast => toast.includes('not removed'))).toEqual([
    `Questions of gone branches were not removed from ${FOLDER}: git for-each-ref: not found`,
  ])
})
