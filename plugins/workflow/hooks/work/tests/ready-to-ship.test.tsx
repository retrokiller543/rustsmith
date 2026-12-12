import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, ROOT, TREE, type TestEngine, type TestOn, type Trace } from './fixtures'
import { sha256, startSession } from './session-kit'
import { gateDigestsKey, GATE_RECORD } from '../gate/digest'
import { keptGate } from './gate-kit'
import { ask, openInbox, titles } from './inbox-kit'
import { gateFile, GATE } from './open-pr-kit'

const READY = 'Ready to ship feat/42-tz'
const pullOf = (state: string, commit = 'abc') => JSON.stringify([{ number: 5, state, isDraft: false, url: 'https://github.com/acme/app/pull/5', branch: BRANCH, commit, comments: 0, checks: [] }])
const OPEN_PULL = pullOf('OPEN')

/** What a test sets up: the text of `gate.json`, the checkout's head and number of uncommitted files, the pull requests the forge lists, and whether the digest of the gate text is kept as the gate tool's own. */
type Setup = { gate: string; head?: string; changes?: number; pulls?: string; sealed?: boolean }

/** A GitHub checkout of the test branch at `head` with `changes` uncommitted files and the `gate.json` text `gate`; the digest of that text is kept unless `sealed` is false. */
async function host(on: TestOn, { gate, head = 'abc', changes = 2, pulls = '[]', sealed = true }: Setup): Promise<Trace> {
  return fakeHost(on, {
    commands: {
      'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
      'gh pr list': { stdout: pulls },
      'git diff HEAD --binary': { stdout: '' },
      'git ls-files --others': { stdout: '' },
      'git rev-parse HEAD^{tree}': { stdout: 't1\n' },
    },
    heads: { [TREE]: head },
    changes,
    files: { [GATE]: gate },
    store: sealed ? await keptGate(gate) : {},
  })
}

/** The bold titles and the button labels of the Needs you tab, opened and closed again. */
async function inboxOf($: TestEngine) {
  const ui = await openInbox($)
  const shown = { titles: await titles(ui), buttons: (await ui.findAll({ type: 'Button' })).map(button => button.props.label) }

  await ui.unmount()

  return shown
}

test('a current passing gate without a pull request offers Ready to ship', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }) })
  await startSession($)

  const shown = await inboxOf($)

  expect(shown.titles).toContain(READY)
  expect(shown.buttons.slice(0, 3)).toEqual(['Commit, push and open the PR', 'Commit only', 'Not yet'])
})

test('a committed reviewed tree offers push and open', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), head: 'def', changes: 0 })
  await startSession($)

  const shown = await inboxOf($)

  expect(shown.titles).toContain(READY)
  expect(shown.buttons.slice(0, 2)).toEqual(['Push and open the PR', 'Not yet'])
})

test('a stale gate offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [], fingerprint: 'old' }) })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a blocked gate offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [], state: 'blocked' }) })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a gate.json the gate tool did not write offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), sealed: false })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a branch with an open pull request offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), pulls: OPEN_PULL })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a branch whose pull request merged at the current head offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), pulls: pullOf('MERGED') })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a branch whose pull request closed at the current head offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), pulls: pullOf('CLOSED') })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain(READY)
})

test('a branch whose merged pull request is at an older head still offers Ready to ship', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), pulls: pullOf('MERGED', 'older') })
  await startSession($)

  expect((await inboxOf($)).titles).toContain(READY)
})

test('a protected branch offers nothing', async ($, on) => {
  const gate = await gateFile({ rows: [], branch: 'main' })

  await fakeHost(on, {
    commands: {
      'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
      'gh pr list': { stdout: '[]' },
      'git diff HEAD --binary': { stdout: '' },
      'git ls-files --others': { stdout: '' },
      'git rev-parse HEAD^{tree}': { stdout: 't1\n' },
    },
    heads: { [ROOT]: 'abc' },
    files: { [`${ROOT}/.tasks/main/gate.json`]: gate },
    store: { [gateDigestsKey(ROOT)]: { version: 1, gates: [{ key: GATE_RECORD, branch: 'main', digest: await sha256(gate) }] } },
  })
  await startSession($)

  expect((await inboxOf($)).titles).not.toContain('Ready to ship main')
})

test('YOLO never ships', async ($, on) => {
  const trace = await host(on, { gate: await gateFile({ rows: [] }) })
  await startSession($)
  await ask($, 'Which flag?')

  const ui = await openInbox($)

  await ui.press({ key: 'yolo' })
  await ui.unmount()

  expect(trace.prompts[0]).not.toContain('Ship feat/42-tz')
  expect((await inboxOf($)).titles).toContain(READY)
})
