import { expect, test } from 'claude-code/testing'

import type { TestEngine, TestOn, Trace } from './fixtures'
import { LEDGER, REQUEST } from './fixtures'
import { gitHubAnswers, held, refresh, watching } from './watch-kit'

const RED = gitHubAnswers({ checks: ['FAILURE'], named: [{ name: 'lint', state: 'FAILURE' }] })
const VIEW = 'gh pr view 12'
const FILES = [
  { name: 'request', path: REQUEST, problem: `The watch request cannot be read; nothing was changed. Repair it: ${REQUEST}` },
  { name: 'events file', path: LEDGER, problem: `The events file of the watch cannot be read; nothing was changed. Repair it, or delete it to start over: ${LEDGER}` },
]

/** Breaks one file of a running watch while CI fails on the forge, expects that nothing is touched, asked or lost, and repairs it. */
async function breakAndRepair($: TestEngine, on: TestOn, path: string, problem: string, spoil: (trace: Trace, unreadable: string[]) => void) {
  const unreadable: string[] = []
  const { trace, calls, tick, change } = await watching($, on, { unreadable })
  const views = () => calls.filter(call => call.startsWith(VIEW)).length

  change(RED)

  const good = new Map(trace.files)
  const before = views()

  spoil(trace, unreadable)

  const spoiled = new Map(trace.files)

  await tick()
  expect(await refresh($)).toContain(problem)
  expect(views()).toBe(before)
  expect(trace.prompts).toEqual([])
  expect([REQUEST, LEDGER].map(file => trace.files.get(file))).toEqual([REQUEST, LEDGER].map(file => spoiled.get(file)))

  trace.files.set(path, good.get(path) ?? '')
  unreadable.length = 0
  await tick()
  await tick()
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('CI failed on c1: "lint" failing')
  expect(held(trace, LEDGER).events).toMatchObject([{ kind: 'ci', seq: 1 }])
  expect(await refresh($)).not.toContain(problem)
}

for (const { name, path, problem } of FILES) {
  test(`a half written ${name} pauses the watch, and once it is whole again the news is reported once`, async ($, on) => {
    await breakAndRepair($, on, path, problem, trace => trace.files.set(path, (trace.files.get(path) ?? '').slice(0, 30)))
  })

  test(`the ${name} cannot be opened: that pauses the watch, and once it can the news is reported once`, async ($, on) => {
    await breakAndRepair($, on, path, problem, (_, unreadable) => unreadable.push(path))
  })
}

test('an events file that holds JSON of another shape is not written over', async ($, on) => {
  await breakAndRepair($, on, LEDGER, FILES[1]?.problem ?? '', trace => trace.files.set(LEDGER, '{"version":1,"seq":4}'))
})

for (const [missing, entry] of [['number', { branch: 'feat/x' }], ['branch', { number: 13 }]] as const) {
  test(`a request with an entry without a ${missing} pauses the watch instead of ending it`, async ($, on) => {
    await breakAndRepair($, on, REQUEST, FILES[0]?.problem ?? '', trace => {
      trace.files.set(REQUEST, JSON.stringify({ pulls: [held(trace, REQUEST), entry], handledThrough: 0, pending: [] }))
    })
  })
}
