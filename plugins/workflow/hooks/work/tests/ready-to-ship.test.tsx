import { expect, test } from 'claude-code/testing'

import { fakeHost, TREE, type TestEngine, type TestOn, type Trace } from './fixtures'
import { startSession } from './session-kit'
import { keptGate } from './gate-kit'
import { ask, openInbox, titles } from './inbox-kit'
import { gateFile, GATE } from './open-pr-kit'

/** What a test sets up: the text of `gate.json`, the checkout's head and number of uncommitted files, and whether the digest of the gate text is kept as the gate tool's own. */
type Setup = { gate: string; head?: string; changes?: number; sealed?: boolean }

/** A GitHub checkout of the test branch at `head` with `changes` uncommitted files and the `gate.json` text `gate`; the digest of that text is kept unless `sealed` is false. */
async function host(on: TestOn, { gate, head = 'abc', changes = 2, sealed = true }: Setup): Promise<Trace> {
  return fakeHost(on, {
    commands: {
      'git remote get-url origin': { stdout: 'git@github.com:acme/app.git\n' },
      'gh pr list': { stdout: '[]' },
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

test('a current passing gate without a pull request offers nothing', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }) })
  await startSession($)

  const shown = await inboxOf($)

  expect(shown.titles).toEqual([])
  expect(shown.buttons).not.toContain('Commit, push and open the PR')
})

test('a committed reviewed tree offers nothing either', async ($, on) => {
  await host(on, { gate: await gateFile({ rows: [] }), head: 'def', changes: 0 })
  await startSession($)

  expect((await inboxOf($)).titles).toEqual([])
})

test('a gate that passes while the session runs raises no notice', async ($, on) => {
  const gate = await gateFile({ rows: [] })
  const trace = await host(on, { gate, sealed: false })

  await startSession($)

  for (const [key, value] of Object.entries(await keptGate(gate))) trace.store.set(key, value)

  await ask($, 'Which flag?', { worktree: TREE })

  expect(trace.notifications).toEqual(['feat/42-tz: Q1 Which flag?'])
  expect((await inboxOf($)).titles).toEqual(['Q1 Which flag?'])
})

test('YOLO hands the agent only what is asked', async ($, on) => {
  const trace = await host(on, { gate: await gateFile({ rows: [] }) })

  await startSession($)
  await ask($, 'Which flag?', { worktree: TREE })

  const ui = await openInbox($)

  await ui.press({ key: 'yolo' })
  await ui.unmount()

  expect(trace.prompts[0]).toContain('Q1 ("Which flag?")')
  expect(trace.prompts[0]).not.toContain('Ship')
})
