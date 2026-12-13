import { expect, test } from 'claude-code/testing'

import { fakeHost, NO_FORGE, ROOT, type Host, type TestEngine, type TestOn, type Trace } from './fixtures'
import { FAILING, REVIEW, review } from './gate-flow-kit'
import { ask, close, openInbox, pick } from './inbox-kit'
import { openSidebar, sha256, startSession } from './session-kit'

/** A session with the sidebar open, whose worktree has a review with one failed finding; what the host kept. */
async function opened($: TestEngine, on: TestOn, extra: Partial<Host> = {}): Promise<Trace> {
  const trace = fakeHost(on, { ...extra, commands: NO_FORGE, files: { [REVIEW]: review('abc', FAILING.slice(0, 1), await sha256('diff')) } })

  await startSession($)
  await openSidebar($).then(ui => ui.unmount())
  trace.opens.length = 0

  return trace
}

test('the titles of the tabs carry how many things wait in them, and a tab where nothing does has its name alone', async ($, on) => {
  const trace = await opened($, on)

  expect([...trace.panes]).toEqual([['workflow-inbox', 'Needs you'], ['workflow-work', 'Work'], ['workflow-review', 'Review 1'], ['workflow-tasks', 'Tasks']])
})

test('the tabs open with their names alone when what waits cannot be counted', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'no state here' }))

  const trace = await opened($, on)

  expect([...trace.panes]).toEqual([['workflow-inbox', 'Needs you'], ['workflow-work', 'Work'], ['workflow-review', 'Review'], ['workflow-tasks', 'Tasks']])
})

test('a title follows its count as questions come and go, and is set only when the count changed', async ($, on) => {
  const trace = await opened($, on)

  await ask($, 'Which port?')
  await ask($, 'Which flag?')
  await close($, 'Q1', { reason: 'found it' })
  expect(trace.opens).toEqual([
    { id: 'workflow-inbox', title: 'Needs you 1' },
    { id: 'workflow-inbox', title: 'Needs you 2' },
    { id: 'workflow-inbox', title: 'Needs you 1' },
  ])
})

test('sending the answers takes the count off', async ($, on) => {
  const trace = await opened($, on)

  await ask($, 'Which flag?', { options: ['--tz'] })

  const ui = await openInbox($)

  await pick(ui, `q:${ROOT}:Q1`, 0)
  await ui.press({ key: 'send' })
  expect(trace.panes.get('workflow-inbox')).toBe('Needs you')
  await ui.unmount()
})

test('a pane the person closed stays closed', async ($, on) => {
  const trace = await opened($, on)

  trace.panes.delete('workflow-inbox')
  await ask($, 'Which port?')
  expect(trace.opens).toEqual([])
  expect(trace.panes.has('workflow-inbox')).toBe(false)
})

test('panes that cannot be listed leave the question asked', async ($, on) => {
  const trace = await opened($, on, { brokenPanes: 'no panes here' })
  const asked = await ask($, 'Which port?')

  expect(asked.deny).toBeUndefined()
  expect(trace.notifications).toEqual(['main: Q1 Which port?'])
})
