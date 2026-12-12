import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { registerConfigHooks } from '../config/register'
import { registerShipHooks } from '../ship/register'

const TIMEOUT = { kind: 'timeout', budget: 5_000 }
const TOO_LONG = 'it took too long'

/** The handler of a hook's `.catch`, and the matcher it was registered for. */
type Catcher = { tool: string | undefined; fails: (error: object) => unknown }

/** Registers hooks into a recorder and answers the `.catch` handlers by event, so a test can hand them a failure the engine would raise. */
function catchers(register: (on: On) => void): Map<string, Catcher[]> {
  const found = new Map<string, Catcher[]>()
  const on = (event: string, matcher: { tool?: string } | unknown) => ({
    catch: (handler: (...args: unknown[]) => unknown) => {
      const tool = typeof matcher === 'object' && matcher !== null ? (matcher as { tool?: string }).tool : undefined

      found.set(event, [...(found.get(event) ?? []), { tool, fails: error => handler({}, {}, { error, called: false }) }])
    },
  })

  register(on as unknown as On)

  return found
}

/** What the `.catch` of a hook answers for a failure that has no message, as an engine timeout does. */
function answerFor(found: Map<string, Catcher[]>, event: string, tool: string) {
  return found.get(event)?.find(catcher => catcher.tool === tool)?.fails(TIMEOUT)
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
