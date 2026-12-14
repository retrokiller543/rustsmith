import { expect, test } from 'claude-code/testing'

import type { ActItem, WorkItem } from '../items/model'
import { cellsOf } from '../view/cells'
import { NO_FORGE, REQUEST, type Host, type TestEngine, type TestOn } from './fixtures'
import { ask } from './inbox-kit'
import { OWNER_SCOPE } from './inbox-cards-kit'
import { bareBranch, BOTTOM, FOLDER, planOf, SLUG, UPPER } from './items-kit'
import { REGISTERED, registeredPlan, tick, UPPER_FOLDER } from './registered-kit'
import { keptScope, unreadableQuestions } from './scope-kit'
import { bandRow, mountBand, openSidebar, runWork, spawnImplementer } from './session-kit'
import { BUILT_ACT, forgeOf, pull, READ_THREADS, startWork, UNREADABLE, watching } from './work-tab-kit'

const PULL = pull({ checks: ['FAILURE'] })
const GREEN = pull()
const HANDED: ActItem = { ...BUILT_ACT, goal: 'fix the typo', handedOffAt: '2026-12-12T10:00:00Z' }
const PENDING = JSON.stringify({ number: 12, branch: BOTTOM, handledThrough: 0, pending: [{ number: 12, kind: 'reply', summary: 'yes' }] })

/** What a test changes: the work the registry holds, the pull requests the forge lists, the commands the host answers, the width of the band and the host itself. */
type Setup = { items?: WorkItem[]; pulls?: object[]; commands?: Host['commands']; columns?: number; files?: Record<string, string>; ticked?: string[] }

/** A session that registered `items`, whose plan's first branch has these pull requests on the forge, and the band drawn in `columns`. */
async function banded($: TestEngine, on: TestOn, { items = [registeredPlan(UPPER_FOLDER)], pulls = [], commands = {}, columns = 120, files = {}, ticked = ['T1', 'T3'] }: Setup = {}) {
  await startWork($, on, items, pulls, { commands: { ...forgeOf(pulls), ...commands }, files }, { bottom: tick(REGISTERED, ...ticked) })
  await (await openSidebar($)).unmount()

  return Object.assign((width = columns) => bandRow($, width), { dot: (width = columns) => dotOf($, width) })
}

/** The colour of the dot of the band drawn in `columns`; the band is mounted again for each look. */
async function dotOf($: TestEngine, columns: number): Promise<unknown> {
  const band = await mountBand($, columns)
  const dot = (await band.find({ type: 'Text', text: '● ' }))?.props.color

  await band.unmount()

  return dot
}

test('the band is one row for the newest unmerged item: its name, its stage and its tasks', async ($, on) => {
  const look = await banded($, on)

  expect(await look()).toBe('● 2026-12-12-export Build · 2/5 tasks  /work')
})

test('the band is the row of the work the session is attached to, not of the newest', async ($, on) => {
  keptScope(on, OWNER_SCOPE)

  const look = await banded($, on, { items: [registeredPlan(UPPER_FOLDER), HANDED] })

  expect(await look()).toBe('● 2026-12-12-export Build · 2/5 tasks  /work')
})

test('the band names an item by its first issue', async ($, on) => {
  const look = await banded($, on, { items: [{ ...registeredPlan(UPPER_FOLDER), issues: ['#42', '#43'] }] })

  expect(await look()).toBe('● #42 Build · 2/5 tasks  /work')
})

test('the band counts the agents that run in the item', async ($, on) => {
  const look = await banded($, on, { items: [{ ...registeredPlan(UPPER_FOLDER), issues: ['#42'] }] })

  await spawnImplementer($, `Build T2 of the plan`, 'format offsets', FOLDER)
  expect(await look()).toBe('● #42 Build · 2/5 tasks · 1 agent  /work')
})

test('what is red comes before the counts, and a failed CI names its pull request', async ($, on) => {
  const look = await banded($, on, { pulls: [PULL] })

  expect(await look()).toBe('● 2026-12-12-export Build · CI failed on #12 · 2/5 tasks  /work')
})

test('a forge that cannot be read is red, and the stage is not claimed as known', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], commands: { 'gh pr list': { exitCode: 1, stderr: 'no network' } } })
  const row = await look()

  expect(row).toContain('Ship? · GitHub cannot be read')
  expect(row).not.toContain('ready for you')
})

test('a character the engine refuses in a name does not take the band down', async ($, on) => {
  const look = await banded($, on, { items: [{ ...HANDED, goal: 'fix\u{10EEEE} it' }], commands: NO_FORGE })

  expect(await look()).toContain('fix⟨U+10EEEE⟩ it')
})

test('a forge with no login for its host leaves the stage unclaimed', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], commands: UNREADABLE })

  expect(await look()).toContain('Ship?')
})

test('a repository without an origin has no pull requests, which is a fact and not a gap', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], commands: NO_FORGE })
  const row = await look()

  expect(row).toContain('Ship')
  expect(row).not.toContain('Ship?')
})

test('agents without a worktree are not counted for an item whose branches have no checkout', async ($, on) => {
  const bare = planOf(SLUG, [BOTTOM, UPPER].map(name => bareBranch(name)))
  const look = await banded($, on, { items: [bare] })

  await spawnImplementer($, 'Build T2 of the plan', 'format offsets', null)
  expect(await look()).not.toContain('agent')
})

test('a handed over item with a green pull request says it is ready for you', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], pulls: [GREEN], commands: READ_THREADS, files: { [REQUEST]: watching(1) } })

  expect(await look()).toBe('● fix the typo Review · 1 PR green · ready for you  /work')
  expect(await look.dot()).toBe('success')
})

test('a handed over item whose threads nobody read is not ready, and its dot is not green', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], pulls: [GREEN] })

  expect(await look()).toBe('● fix the typo Review?  /work')
  expect(await look.dot()).toBe('warning')
})

test('a handed over stack says the stack is ready for you', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const [first] = plan.stacks
  const stacked = { ...plan, stacks: first === undefined ? [] : [first], handedOffAt: '2026-12-12T10:00:00Z' }
  const upper = { ...GREEN, number: 13, branch: UPPER }
  const look = await banded($, on, { items: [stacked], pulls: [GREEN, upper], ticked: ['T1', 'T2', 'T3'], commands: READ_THREADS, files: { [REQUEST]: watching(2) } })

  expect(await look()).toBe('● 2026-12-12-export Review · 2 PRs green · stack ready for you  /work')
})

test('a failed CI stays in the band as last read once the forge cannot be read', async ($, on) => {
  let isDown = false

  await startWork($, on, [registeredPlan(UPPER_FOLDER)], [PULL], { respond: line => (isDown && line.startsWith('gh pr list') ? { exitCode: 1, stderr: 'no network' } : undefined) }, { bottom: tick(REGISTERED, 'T1', 'T3') })
  await (await openSidebar($)).unmount()
  expect(await bandRow($, 120)).toContain('CI failed on #12')

  isDown = true
  await runWork($, 'work')

  const row = await bandRow($, 120)

  expect(row).toContain('CI failed on #12, last read')
  expect(row).toContain('GitHub cannot be read')
})

test('a conflict stays in the band as last read once the forge cannot be read', async ($, on) => {
  let isDown = false
  const view = { stdout: JSON.stringify({ state: 'OPEN', isDraft: false, commit: 'abc', checks: ['SUCCESS'], mergeable: 'CONFLICTING' }) }
  const respond = (line: string) => (isDown && line.startsWith('gh pr list') ? { exitCode: 1, stderr: 'no network' } : undefined)

  await startWork($, on, [HANDED], [GREEN], { commands: { ...forgeOf([GREEN]), ...READ_THREADS, 'gh pr view': view }, files: { [REQUEST]: watching(1) }, respond }, { bottom: tick(REGISTERED, 'T1', 'T3') })
  await (await openSidebar($)).unmount()
  expect(await bandRow($, 120)).toContain('#12 conflicts')
  expect(await bandRow($, 120)).not.toContain('last read')

  isDown = true
  await runWork($, 'work')

  const row = await bandRow($, 120)

  expect(row).toContain('#12 conflicts, last read')
  expect(row).toContain('GitHub cannot be read')
})

test('a handed over item whose pull request went red again is not ready', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], pulls: [PULL], commands: READ_THREADS, files: { [REQUEST]: watching(1) } })
  const row = await look()

  expect(row).toContain('Green · CI failed on #12')
  expect(row).not.toContain('ready for you')
})

test('a merged pull request whose CI failed is not red while the branches above it are not merged', async ($, on) => {
  const plan = registeredPlan(UPPER_FOLDER)
  const [first] = plan.stacks
  const bottom = first?.branches.map(branch => (branch.name === BOTTOM ? { ...branch, pull: 12 } : branch)) ?? []
  const stacked = { ...plan, stacks: first === undefined ? [] : [{ ...first, branches: bottom }] }
  const look = await banded($, on, { items: [stacked], pulls: [{ ...PULL, state: 'MERGED' }], commands: READ_THREADS, files: { [REQUEST]: watching(1) } })
  const row = await look()

  expect(row).not.toContain('CI failed')
  expect(await look.dot()).not.toBe('error')
})

test('what waits in Needs you is counted as its tab counts it, and drawing reads nothing', async ($, on) => {
  let isDrawing = false
  let reads = 0

  on('state.get', (_, e, next) => {
    if (!isDrawing) return next(e)

    reads += 1

    return { deny: 'the band must not read the state' }
  })

  const look = await banded($, on)

  await ask($, 'Which port?')
  await ask($, 'Which flag?')
  isDrawing = true
  expect(await look()).toBe('● 2026-12-12-export Build · 2/5 tasks · ◆ 2 need you  /work')
  expect(reads).toBe(0)
})

test('a count of Needs you that could not be read is said, not left out', async ($, on) => {
  unreadableQuestions(on, 'no state here')

  const look = await banded($, on)

  expect(await look()).toBe('● 2026-12-12-export Build · 2/5 tasks · ◆ ? need you  /work')
})

test('a count of Needs you that cannot be read on a refresh replaces the one made before', async ($, on) => {
  let isDown = false

  on('state.get', (_, e, next) => (isDown ? { deny: 'no state here' } : next(e)))

  const look = await banded($, on)

  await ask($, 'Which port?')
  expect(await look()).toContain('◆ 1 need you')

  isDown = true
  await ask($, 'Which flag?')
  expect(await look()).toContain('◆ ? need you')
})

test('in a narrow band the counts drop first, then what is red and what needs you, until the name and the stage are left', async ($, on) => {
  const items = [{ ...registeredPlan(UPPER_FOLDER), issues: ['#42'] }]
  const look = await banded($, on, { items, pulls: [PULL], columns: 130 })

  await ask($, 'Which port?')
  await spawnImplementer($, `Build T2 of the plan`, 'format offsets', FOLDER)
  expect(await look()).toBe('● #42 Build · CI failed on #12 · 2/5 tasks · 1 agent · ◆ 1 need you  /work')
  expect(await look(64)).toBe('● #42 Build · CI failed on #12 · 2/5 tasks · ◆ 1 need you  /work')
  expect(await look(52)).toBe('● #42 Build · CI failed on #12 · ◆ 1 need you  /work')
  expect(await look(48)).toBe('● #42 Build · CI failed on #12  /work')
  expect(await look(30)).toBe('● #42 Build · CI faile…  /work')
  expect(await look(24)).toBe('● #42 Build  /work')
})

test('at about 24 columns the row keeps a cut name and the stage, and no row is wider than its band', async ($, on) => {
  const items = [{ ...registeredPlan(UPPER_FOLDER), slug: 'a-very-long-plan-name-for-the-export' }]
  const look = await banded($, on, { items, pulls: [PULL], columns: 24 })
  const row = await look()

  expect(cellsOf(row)).toBeLessThanOrEqual(24)
  expect(row).toMatch(/^● a-very.*… Build/)
})

test('the cells of the row are counted, not its characters', async ($, on) => {
  const items = [{ ...registeredPlan(UPPER_FOLDER), issues: ['修正修正修正修正修正修正'] }]
  const look = await banded($, on, { items, columns: 22 })

  expect(cellsOf(await look())).toBeLessThanOrEqual(22)
})

test('a detached HEAD does not stop the row', async ($, on) => {
  const look = await banded($, on, { commands: { 'git symbolic-ref HEAD': { exitCode: 1 } } })

  expect(await look()).toContain('Build')
})

test('a merged item has no row, and the band keeps the facts it had', async ($, on) => {
  const look = await banded($, on, { items: [{ ...HANDED, branch: { ...HANDED.branch, merged: 'abc' } }], pulls: [] })
  const row = await look()

  expect(row).not.toContain('fix the typo')
  expect(row).toBe('● 3 worktrees · 1 review open  /work')
})

test('the dot stays red when the red part was dropped for lack of room', async ($, on) => {
  const look = await banded($, on, { pulls: [PULL], columns: 24 })

  expect(await look()).not.toContain('CI failed')
  expect(await look.dot()).toBe('error')
})

test('the dot stays warning when the part that waits on you was dropped for lack of room', async ($, on) => {
  const look = await banded($, on, { items: [HANDED], pulls: [GREEN] })

  await ask($, 'Which port?')
  expect(await look(24)).not.toContain('need you')
  expect(await look.dot(24)).toBe('warning')
})

test('the watch awaiting count is left out while Needs you has its count', async ($, on) => {
  const look = await banded($, on, { files: { [REQUEST]: PENDING } })

  await ask($, 'Which port?')
  expect(await look()).not.toContain('awaiting you')
})

test('the watch awaiting count is drawn while Needs you cannot be counted', async ($, on) => {
  unreadableQuestions(on, 'no state here')

  const look = await banded($, on, { files: { [REQUEST]: PENDING } })

  expect(await look()).toContain('◆ ? need you · 1 awaiting you')
})
