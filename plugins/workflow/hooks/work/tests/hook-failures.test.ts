import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { registerConfigHooks } from '../config/register'
import { registerShipHooks } from '../ship/register'
import { registerCommitHooks } from '../tasks/commit-check'

const TIMEOUT = { kind: 'timeout', budget: 5_000 }
const TOO_LONG = 'it took too long'
const RAN = 'the call went on'

/** The handler of a hook's `.catch`, and the matcher it was registered for. */
type Catcher = { tool: string | undefined; fails: (error: object, call: object) => unknown }

/** Registers hooks into a recorder and answers the `.catch` handlers by event, so a test can hand them a failure the engine would raise. */
function catchers(register: (on: On) => void): Map<string, Catcher[]> {
  const found = new Map<string, Catcher[]>()
  const on = (event: string, matcher: { tool?: string } | unknown) => ({
    catch: (handler: (...args: unknown[]) => unknown) => {
      const tool = typeof matcher === 'object' && matcher !== null ? (matcher as { tool?: string }).tool : undefined

      found.set(event, [...(found.get(event) ?? []), { tool, fails: (error, call) => handler({}, call, Object.assign(() => RAN, { error, called: false })) }])
    },
  })

  register(on as unknown as On)

  return found
}

/** What the `.catch` of a hook answers for a failure that has no message, as an engine timeout does; `call` is the tool call that was judged. */
function answerFor(found: Map<string, Catcher[]>, event: string, tool: string, call = {}) {
  return found.get(event)?.find(catcher => catcher.tool === tool)?.fails(TIMEOUT, call)
}

test('a write_config hook that outran its budget is denied with the cause given as too long, not as a stray object', () => {
  const found = catchers(registerConfigHooks)

  expect(answerFor(found, 'tool.check', 'mcp__workflow__write_config')).toEqual({ decision: 'deny', reason: `write_config could not be checked: ${TOO_LONG}; nothing was run or written.` })
  expect(JSON.stringify(answerFor(found, 'tool.run', 'mcp__workflow__write_config'))).toContain(TOO_LONG)
})

test('an open_pr hook that outran its budget is denied with the cause given as too long, for the check and for the run', () => {
  const found = catchers(registerShipHooks)

  expect(JSON.stringify(answerFor(found, 'tool.check', 'mcp__workflow__open_pr'))).toContain(`open_pr could not be checked: ${TOO_LONG};`)
  expect(JSON.stringify(answerFor(found, 'tool.run', 'mcp__workflow__open_pr'))).toContain(`open_pr failed: ${TOO_LONG}.`)
})

test('a commit hook that outran its budget refuses the commit of an agent with the cause given as too long', () => {
  const found = catchers(registerCommitHooks)

  expect(answerFor(found, 'tool.run', 'Bash', { agentId: 'a1', command: 'git commit -m x' })).toEqual({ deny: `The commit was refused: it could not be checked: ${TOO_LONG}.` })
})

test('a commit hook that failed lets another command of an agent run, and every command of the main conversation', () => {
  const found = catchers(registerCommitHooks)

  expect(answerFor(found, 'tool.run', 'Bash', { agentId: 'a1', command: 'just test' })).toBe(RAN)
  expect(answerFor(found, 'tool.run', 'Bash', { command: 'git commit -m x' })).toBe(RAN)
})
