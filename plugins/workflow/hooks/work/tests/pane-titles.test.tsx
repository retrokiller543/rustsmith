import { expect, test } from 'claude-code/testing'

import { fakeHost, NO_FORGE, ROOT, type TestEngine, type TestOn, type Trace } from './fixtures'
import { FAILING, REVIEW, review } from './gate-flow-kit'
import { ask, close, mountInbox, openInbox, pick } from './inbox-kit'
import { openSidebar, sha256, startSession, tabLabels } from './session-kit'

/** A session with the sidebar open, whose worktree has a review with one failed finding; the pane and what the host kept. */
async function opened($: TestEngine, on: TestOn): Promise<{ trace: Trace; ui: Awaited<ReturnType<typeof openSidebar>> }> {
  const trace = fakeHost(on, { commands: NO_FORGE, files: { [REVIEW]: review('abc', FAILING.slice(0, 1), await sha256('diff')) } })

  await startSession($)

  const ui = await openSidebar($)

  trace.opens.length = 0

  return { trace, ui }
}

test('the tab bar carries how many things wait in each tab, and a tab where nothing does has its name alone', async ($, on) => {
  const { ui } = await opened($, on)

  expect(await tabLabels(ui)).toEqual(['Work', 'Needs you', 'Tasks', 'Review 1'])
  await ui.unmount()
})

test('what waits that cannot be counted is a question mark', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'no state here' }))

  const { ui } = await opened($, on)

  expect(await tabLabels(ui)).toEqual(['Work', 'Needs you ?', 'Tasks', 'Review 1'])
  await ui.unmount()
})

test('a count follows the questions as they come and go, and opens no pane', async ($, on) => {
  const { trace, ui } = await opened($, on)
  const counts: (string | undefined)[] = []
  const look = async () => {
    const drawn = await mountInbox($)

    counts.push((await tabLabels(drawn))[1])
    await drawn.unmount()
  }

  await ui.unmount()
  await ask($, 'Which port?')
  await look()
  await ask($, 'Which flag?')
  await look()
  await close($, 'Q1', { reason: 'found it' })
  await look()
  expect(counts).toEqual(['Needs you 1', 'Needs you 2', 'Needs you 1'])
  expect(trace.opens).toEqual([])
})

test('sending the answers takes the count off', async ($, on) => {
  const { ui: sidebar } = await opened($, on)

  await sidebar.unmount()
  await ask($, 'Which flag?', { options: ['--tz'] })

  const ui = await openInbox($)

  expect(await tabLabels(ui)).toContain('Needs you 1')
  await pick(ui, `q:${ROOT}:Q1`, 0)
  await ui.press({ key: 'send' })
  expect(await tabLabels(ui)).toContain('Needs you')
  await ui.unmount()
})
