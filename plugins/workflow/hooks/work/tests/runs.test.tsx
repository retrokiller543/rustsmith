import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { forgetFinishedRuns, runEnded, runStarted, runUsedTool } from '../runs'
import { board } from '../state'
import { fakeHost, NO_FORGE, TREE, type TestEngine, type TestOn } from './fixtures'
import { openSidebar, spawnImplementer, startSession } from './session-kit'

const A = '/w/a'
const B = '/w/b'
const BASE = '/w/base'

/** A session with an implementer of T1.2 started in the worktree and reported done. */
async function afterFirstRun($: TestEngine, on: TestOn) {
  fakeHost(on, { commands: NO_FORGE, plans: {} })
  await startSession($)
  await spawnImplementer($, 'Build T1.2 of the plan', 'Parse')
  await $.agent.report({ agentId: 'a1', subagentType: 'workflow:junior-implementer', provider: { plugin: 'workflow', tier: 'user' }, status: 'completed', text: 'done' })
}

/** The run lines the Work tab shows, and whether it lists a run under no worktree. */
async function shownRuns($: TestEngine): Promise<{ lines: string[]; isUnplaced: boolean }> {
  const ui = await openSidebar($)
  const lines = await ui.findAll({ type: 'Text', text: /junior/ })
  const unplaced = await ui.find({ type: 'Text', text: 'Other implementers' })

  await ui.unmount()

  return { lines: lines.map(line => line.text ?? ''), isUnplaced: unplaced !== undefined }
}

test('a resumed agent keeps the label and checkout of its run, whatever the message to it names', async ($, on) => {
  await afterFirstRun($, on)
  await spawnImplementer($, 'Fix T9 as the review said', 'Fix', null, 'a1')

  const { lines, isUnplaced } = await shownRuns($)

  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(/^junior · T1\.2 Parse · starting/)
  expect(isUnplaced).toBe(false)
})

test('a resumed agent keeps them also when the board already forgot its run', () => {
  const $ = { ui: { invalidate: () => undefined } } as unknown as EngineInterface
  const first = { description: 'Parse', prompt: `**Worktree:** ${TREE}\nBuild T1.2 of the plan` }

  board.runs.clear()
  runStarted($, 'x1', 'junior', first, 'm')
  runEnded($, 'x1', 'completed')

  const ended = board.runs.get('x1')

  if (ended !== undefined) ended.endedAt = 0

  forgetFinishedRuns()
  expect(board.runs.has('x1')).toBe(false)

  runStarted($, 'x1', 'junior', { description: 'Fix', prompt: 'Also mind T9', resume: { agentId: 'x1' } }, 'm')
  expect(board.runs.get('x1')).toMatchObject({ label: 'T1.2 Parse', checkout: TREE, status: 'running', endedAt: null })

  runStarted($, 'x2', 'junior', { description: 'Fix', prompt: 'Also mind T9', resume: { agentId: 'x2' } }, 'm')
  expect(board.runs.get('x2')?.label).toBe('T9 Fix')
})

test('an agent that is not resumed takes its label from its own prompt', async ($, on) => {
  await afterFirstRun($, on)
  await spawnImplementer($, 'Build T3 of the plan', 'Show')

  expect((await shownRuns($)).lines.map(line => line.slice(0, 20))).toEqual(['junior · T1.2 Parse ', 'junior · T3 Show · s'])
})

/** A board of three checkouts, and an engine that only repaints. */
function threeCheckouts(): EngineInterface {
  board.runs.clear()
  board.checkouts = [A, B, BASE].map(path => ({ path })) as unknown as typeof board.checkouts

  return { ui: { invalidate: () => undefined } } as unknown as EngineInterface
}

/** The checkout a run is in after its agent read a file in `where`. */
function afterRead($: EngineInterface, agentId: string, where: string): string | null {
  runUsedTool($, agentId, 'Read', { file_path: `${where}/x.ts` })

  return board.runs.get(agentId)?.checkout ?? null
}

test('a run whose prompt named its worktree stays there whatever its agent touches', () => {
  const $ = threeCheckouts()

  runStarted($, 'n1', 'junior', { description: 'Fix', prompt: `**Worktree:** ${A}\nBuild T1` }, 'm')
  expect(afterRead($, 'n1', B)).toBe(A)
  expect(afterRead($, 'n1', BASE)).toBe(A)
})

test('a run whose checkout was only guessed from a path in its prompt follows the files it touches', () => {
  const $ = threeCheckouts()

  runStarted($, 'g1', 'junior', { description: 'Fix', prompt: `Build T1 in ${A}/src` }, 'm')
  expect(board.runs.get('g1')?.checkout).toBe(A)
  expect(afterRead($, 'g1', B)).toBe(B)
})

test('a run whose prompt names no worktree and no path follows the files it touches, to the first and then to another', () => {
  const $ = threeCheckouts()

  runStarted($, 'u1', 'junior', { description: 'Fix', prompt: 'Build T1' }, 'm')
  expect(board.runs.get('u1')?.checkout).toBeNull()
  expect(afterRead($, 'u1', BASE)).toBe(BASE)
  expect(afterRead($, 'u1', B)).toBe(B)
})

test('a resumed agent keeps whether its worktree was named, also once the board forgot its run', () => {
  const $ = threeCheckouts()
  const resumed = { description: 'Fix', prompt: 'Also mind T9' }

  runStarted($, 'r1', 'junior', { description: 'Fix', prompt: `**Worktree:** ${A}\nBuild T1` }, 'm')
  runStarted($, 'r2', 'junior', { description: 'Fix', prompt: 'Build T1' }, 'm')

  for (const id of ['r1', 'r2']) {
    runEnded($, id, 'completed')
    ;(board.runs.get(id) as { endedAt: number }).endedAt = 0
  }

  forgetFinishedRuns()
  runStarted($, 'r1', 'junior', { ...resumed, resume: { agentId: 'r1' } }, 'm')
  runStarted($, 'r2', 'junior', { ...resumed, resume: { agentId: 'r2' } }, 'm')
  expect(afterRead($, 'r1', B)).toBe(A)
  expect(afterRead($, 'r2', B)).toBe(B)
})

test('a worktree named in backticks, quotes or brackets, or with a full stop after it, still pins the run there', () => {
  const $ = threeCheckouts()
  const framed = ['`' + A + '`', '"' + A + '"', '<' + A + '>', A + '.', '`' + A + '`.']

  framed.forEach((named, at) => {
    runStarted($, `f${at}`, 'junior', { description: 'Fix', prompt: `**Worktree:** ${named}\nBuild T1` }, 'm')
    expect(board.runs.get(`f${at}`)?.checkout).toBe(A)
    expect(afterRead($, `f${at}`, B)).toBe(A)
  })
})

test('a worktree the prompt names but no checkout is, pins nothing: the run follows the files it touches', () => {
  const $ = threeCheckouts()

  runStarted($, 'k1', 'junior', { description: 'Fix', prompt: '**Worktree:** /nowhere/else\nBuild T1' }, 'm')
  expect(board.runs.get('k1')?.isNamed).toBe(false)
  expect(afterRead($, 'k1', B)).toBe(B)
})
