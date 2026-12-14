import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { registerConfigHooks } from '../config/register'
import { registerShipHooks } from '../ship/register'
import { registerCommitHooks } from '../tasks/commit-check'
import { captured, failedNext, fakeEngine, STOPPED, WENT_ON } from './engine-kit'

/** What the handler of a hook's failures answers for one the engine stopped; `call` is the tool call that was judged. */
async function answerFor(register: (on: On) => void, event: string, tool: string, call = {}) {
  return captured(register, event, tool).failed(fakeEngine().$, call, failedNext([], undefined, false))
}

test('a write_config hook that outran its budget is denied with the cause given as too long, not as a stray object', async () => {
  expect(await answerFor(registerConfigHooks, 'tool.check', 'mcp__workflow__write_config')).toEqual({ decision: 'deny', reason: `write_config could not be checked: ${STOPPED}; nothing was run or written.` })
  expect(JSON.stringify(await answerFor(registerConfigHooks, 'tool.run', 'mcp__workflow__write_config'))).toContain(STOPPED)
})

test('an open_pr hook that outran its budget is denied with the cause given as too long, for the check and for the run', async () => {
  expect(JSON.stringify(await answerFor(registerShipHooks, 'tool.check', 'mcp__workflow__open_pr'))).toContain(`open_pr could not be checked: ${STOPPED};`)
  expect(JSON.stringify(await answerFor(registerShipHooks, 'tool.run', 'mcp__workflow__open_pr'))).toContain(`open_pr failed: ${STOPPED}.`)
})

test('a commit hook that outran its budget refuses the commit of an agent with the cause given as too long', async () => {
  expect(await answerFor(registerCommitHooks, 'tool.run', 'Bash', { agentId: 'a1', command: 'git commit -m x' })).toEqual({ deny: `The commit was refused: it could not be checked: ${STOPPED}.` })
})

test('a commit hook that failed lets another command of an agent run, and every command of the main conversation', async () => {
  expect(await answerFor(registerCommitHooks, 'tool.run', 'Bash', { agentId: 'a1', command: 'just test' })).toBe(WENT_ON)
  expect(await answerFor(registerCommitHooks, 'tool.run', 'Bash', { command: 'git commit -m x' })).toBe(WENT_ON)
})
