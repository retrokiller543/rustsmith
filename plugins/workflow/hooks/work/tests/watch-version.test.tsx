import { expect, test } from 'claude-code/testing'

import { BRANCH, LEDGER, REQUEST, TREE } from './fixtures'
import { mountBand } from './session-kit'
import { gitHubAnswers, held, REQUEST_FILE, refresh, watched } from './watch-kit'

const FIELDS = { pulls: [{ number: 12, branch: BRANCH, worktree: TREE }], handledThrough: 0, pending: [{ number: 12, kind: 'reply', summary: 'yes' }] }
const NEWER_REQUEST = JSON.stringify({ version: 2, ...FIELDS })
const RED = gitHubAnswers({ checks: ['FAILURE'], named: [{ name: 'lint', state: 'FAILURE' }] })
const PULL = { number: 12, seen: [], state: 'open', ci: 'passed', commit: 'c1', checkedAt: 0 }
const NEWER_LEDGER = JSON.stringify({ version: 2, seq: 0, wokeThrough: 0, pulls: [PULL], events: [] })
const UPDATE = 'Update the workflow plugin.'

for (const [name, version] of [['without a version', {}], ['of this version', { version: 1 }]] as const) {
  test(`a request ${name} is watched`, async ($, on) => {
    const { events } = await watched($, on, [RED], { request: JSON.stringify({ ...version, ...FIELDS }) })

    expect(events.map(event => event.kind)).toEqual(['ci'])
  })

  test(`an events file ${name} is read on, and written back with one`, async ($, on) => {
    const ledger = JSON.stringify({ ...version, seq: 4, wokeThrough: 4, pulls: [PULL], events: [] })
    const { events, trace } = await watched($, on, [RED], { ledger })

    expect(events).toMatchObject([{ kind: 'ci', seq: 5 }])
    expect(held(trace, LEDGER).version).toBe(1)
  })
}

test('a request of a newer version is not watched, and nothing is touched', async ($, on) => {
  const { calls, shown, trace } = await watched($, on, [RED], { request: NEWER_REQUEST, ledger: NEWER_LEDGER })

  expect(shown).toContain('The watch request is in a version this version of the workflow plugin does not read')
  expect(shown).toContain(UPDATE)
  expect(calls.some(call => call.startsWith('gh pr view'))).toBe(false)
  expect(trace.prompts).toEqual([])
  expect([trace.files.get(REQUEST), trace.files.get(LEDGER)]).toEqual([NEWER_REQUEST, NEWER_LEDGER])
})

test('an events file of a newer version is left as it is, while what waits is still shown', async ($, on) => {
  const { calls, trace } = await watched($, on, [RED, RED], { request: JSON.stringify(FIELDS), ledger: NEWER_LEDGER })
  const band = await mountBand($)
  const shown = (await band.find({ type: 'Text', text: /watching/ }))?.text

  expect(shown).toContain('1 awaiting you')
  expect(shown).toContain('The events file of the watch is in a version this version of the workflow plugin does not read')
  expect(shown).toContain(UPDATE)
  expect(calls.some(call => call.startsWith('gh pr view'))).toBe(false)
  expect(trace.prompts).toEqual([])
  expect(trace.files.get(LEDGER)).toBe(NEWER_LEDGER)
  await band.unmount()
})

test('the end of the watch removes the events file it wrote, but not one of a newer version', async ($, on) => {
  const { trace } = await watched($, on, [RED], { request: REQUEST_FILE, ledger: NEWER_LEDGER })

  trace.files.delete(REQUEST)

  expect(await refresh($)).not.toContain('Watching')
  expect(trace.files.get(LEDGER)).toBe(NEWER_LEDGER)
})
