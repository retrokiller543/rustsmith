import type { AgentInfo } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import type { Verdict } from '../limits'
import { fakeHost, TREE, type TestEngine, type TestOn } from './fixtures'
import { spawnImplementer, startSession } from './session-kit'

const GRANTED = 'forge grant G1: commit on branch feat/42-tz of github.com/acme/shop, for this session'

/** How a test sets up the host: the agents it lists (null: the host cannot list them) and whether the board spawns implementer `a1`. */
type Setup = { listed?: AgentInfo[] | null; isSpawned?: boolean }

function agent(id: string, type: string, parentId?: string): AgentInfo {
  return {
    id,
    type,
    description: 'T2 x',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'T2 x',
    startTime: 1_000,
    cwd: TREE,
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    ...(parentId === undefined ? {} : { parentId }),
  }
}

async function setUp($: TestEngine, on: TestOn, core: Verdict, { listed = [], isSpawned = true }: Setup = {}) {
  fakeHost(on, { commands: {} })
  on('tool.check', () => core)

  if (listed !== null) on('agent.list', () => ({ value: listed }))

  await startSession($)

  if (isSpawned) await spawnImplementer($, 'Build T2 of the plan', 'format offsets')
}

function check($: TestEngine, command: string, agentId?: string) {
  return $.tool.check({ tool: 'Bash', input: { command }, ...(agentId === undefined ? {} : { agentId }) })
}

test('an implementer commit asks for approval', async ($, on) => {
  await setUp($, on, { decision: 'allow' })

  const verdict = await check($, 'git commit -m wip', 'a1')

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toMatch(/^An implementer may not commit/)
})

test('an implementer commit that a forge grant covers is allowed with the grant', async ($, on) => {
  await setUp($, on, { decision: 'allow', reason: GRANTED })

  const verdict = await check($, 'git commit -m wip', 'a1')

  expect(verdict).toEqual({ decision: 'allow', reason: GRANTED })
})

test('the lead, which has no agent id, may commit', async ($, on) => {
  await setUp($, on, { decision: 'allow' })

  const verdict = await check($, 'git commit -m wip')

  expect(verdict.decision).toBe('allow')
})

test('an agent that is not an implementer may commit', async ($, on) => {
  await setUp($, on, { decision: 'allow' })

  const verdict = await check($, 'git commit -m wip', 'a2')

  expect(verdict.decision).toBe('allow')
})

test('an implementer may run a command that is not limited', async ($, on) => {
  await setUp($, on, { decision: 'allow' })

  const verdict = await check($, 'cargo test', 'a1')

  expect(verdict.decision).toBe('allow')
})

test('an implementer push that the core asks about keeps the ask with no reason', async ($, on) => {
  await setUp($, on, { decision: 'ask' })

  const verdict = await check($, 'git push', 'a1')

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toBeUndefined()
})

test('an implementer the host lists but this board did not start is held to the limits', async ($, on) => {
  await setUp($, on, { decision: 'allow' }, { listed: [agent('a3', 'workflow:implementer')], isSpawned: false })

  const verdict = await check($, 'git commit -m wip', 'a3')

  expect(verdict.decision).toBe('ask')
})

test('an agent an implementer of this board spawned is held to the limits', async ($, on) => {
  await setUp($, on, { decision: 'allow' }, { listed: [agent('a4', 'Explore', 'a1')] })

  const verdict = await check($, 'git push', 'a4')

  expect(verdict.decision).toBe('ask')
})

test('an agent below a listed implementer, at any depth, is held to the limits', async ($, on) => {
  const listed = [agent('a3', 'workflow:implementer'), agent('a5', 'general-purpose', 'a3'), agent('a6', 'Explore', 'a5')]

  await setUp($, on, { decision: 'allow' }, { listed, isSpawned: false })

  const verdict = await check($, 'git commit -m wip', 'a6')

  expect(verdict.decision).toBe('ask')
})

test('agents whose parents form a cycle without an implementer may commit', async ($, on) => {
  const listed = [agent('a7', 'general-purpose', 'a8'), agent('a8', 'general-purpose', 'a7')]

  await setUp($, on, { decision: 'allow' }, { listed, isSpawned: false })

  const verdict = await check($, 'git commit -m wip', 'a7')

  expect(verdict.decision).toBe('allow')
})

test('an allow asks, saying why, when the agents cannot be listed', async ($, on) => {
  await setUp($, on, { decision: 'allow' }, { listed: null })

  const verdict = await check($, 'cargo test', 'a2')

  expect(verdict.decision).toBe('ask')
  expect(verdict.reason).toMatch(/^The implementer limits could not be checked: .*agent\.list/)
})

test('a deny stays a deny when the agents cannot be listed', async ($, on) => {
  await setUp($, on, { decision: 'deny', reason: 'no' }, { listed: null })

  const verdict = await check($, 'git push', 'a2')

  expect(verdict).toEqual({ decision: 'deny', reason: 'no' })
})
