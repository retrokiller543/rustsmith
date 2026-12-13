import { expect, test } from 'claude-code/testing'

import type { TestEngine, TestOn } from './fixtures'
import { LEDGER, REQUEST } from './fixtures'
import { runWork } from './session-kit'
import { gitHubAnswers, held, REQUEST_FILE, watching } from './watch-kit'

const QUIET = gitHubAnswers()
const RED = gitHubAnswers({ checks: ['FAILURE'], named: [{ name: 'lint', state: 'FAILURE' }] })
const REDDER = gitHubAnswers({ checks: ['FAILURE'], named: ['lint', 'test'].map(name => ({ name, state: 'FAILURE' })) })

/** What an engine answers a submitted prompt: it entered, or it was dropped. */
type Answer = { text: string } | { drop: string }

/** Starts a watch on an engine that answers each submitted prompt with `answer`; the prompts it was given. */
async function answering($: TestEngine, on: TestOn, answer: (text: string) => Answer | Promise<Answer>) {
  const submitted: string[] = []

  on('prompt.submit', (_, e) => {
    submitted.push(e.text)

    return answer(e.text)
  })

  return { ...(await watching($, on, { isPromptRefused: true })), submitted }
}

test('news that /work finds, where the engine takes no prompt, wakes the session at the next tick of the timer, once', async ($, on) => {
  const { trace, change, tick } = await watching($, on)

  change(RED)
  await runWork($, '')

  expect(held(trace, LEDGER).seq).toBe(1)
  expect(trace.prompts).toEqual([])

  await tick()
  expect(trace.prompts).toHaveLength(1)
  expect(trace.prompts[0]).toContain('CI failed on c1: "lint" failing')
  expect(held(trace, LEDGER).wokeThrough).toBe(1)

  await tick()
  await runWork($, '')
  await tick()
  expect(trace.prompts).toHaveLength(1)
})

test('a push while a check still looks for the repository is not forgotten: the next tick checks again', async ($, on) => {
  let find = () => {}
  const finding = new Promise<void>(resolve => {
    find = resolve
  })
  const holds: Record<string, Promise<void>> = {}
  const { calls, tick, change } = await watching($, on, { holds })
  const views = () => calls.filter(call => call.startsWith('gh pr view 12')).length
  const before = views()

  change(QUIET)
  holds['git remote get-url origin'] = finding
  await tick()
  expect(views()).toBe(before)

  await $.tool.call({ tool: 'Bash', command: 'git push' })
  find()
  await tick()
  expect(views()).toBe(before + 2)
})

test('while a wake-up waits for the engine no other is submitted, and once it entered only later news is', async ($, on) => {
  let enter = () => {}
  const entering = new Promise<void>(resolve => {
    enter = resolve
  })
  const { submitted, trace, find, tick } = await answering($, on, async text => {
    await entering

    return { text }
  })

  await find(RED)
  await tick()
  await find(REDDER)
  expect(submitted).toHaveLength(1)
  expect(held(trace, LEDGER)).toMatchObject({ seq: 2, wokeThrough: 0 })

  enter()
  await tick()
  await tick()
  expect(submitted).toHaveLength(2)
  expect(submitted[1]).toContain('set handledThrough to 2')
  expect(held(trace, LEDGER).wokeThrough).toBe(2)
})

test('a wake-up that was dropped is made anew at every tick, with what is new by then, until one enters', async ($, on) => {
  const { submitted, find, tick } = await answering($, on, text => (text.includes('"test"') ? { text } : { drop: 'not now' }))

  await find(RED)
  await tick()
  expect(submitted).toHaveLength(2)
  expect(submitted[1]).toBe(submitted[0])

  await find(REDDER)
  await tick()
  expect(submitted).toHaveLength(3)
  expect(submitted[2]).toContain('CI failed on c1: "lint" failing; CI failed on c1: "test" failing')
})

test('a wake-up that was dropped is not made again once the skill has handled the events', async ($, on) => {
  const { submitted, trace, find, tick } = await answering($, on, () => ({ drop: 'not now' }))

  await find(RED)
  trace.files.set(REQUEST, JSON.stringify({ ...JSON.parse(REQUEST_FILE), handledThrough: 1 }))
  await tick()

  expect(submitted).toHaveLength(1)
})
