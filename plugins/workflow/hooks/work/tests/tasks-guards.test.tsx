import type { EngineInterface } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { itemsKey } from '../items/registry'
import { commitLastTick } from '../tasks/registered'
import { BOTTOM, changed, COMMIT, COPY, DRAFT, FOLDER, SLUG, UPPER } from './items-kit'
import { ROOT } from './fixtures'
import { DONE, REGISTERED, registeredPlan, RUN, start, tick, UPPER_COPY, UPPER_FOLDER } from './registered-kit'
import { openTab, spawnImplementer } from './session-kit'

const DOCS_DIRS = { [FOLDER]: [], [`${FOLDER}/docs/plans`]: [SLUG], [UPPER_FOLDER]: [] }
const OTHER_COPY = `${FOLDER}/docs/plans/other/plan.md`
const ELSEWHERE = `${ROOT}/elsewhere.md`
const ALIAS = `${FOLDER}/docs/plans/alias/plan.md`
const UPPER_HEAD = { [FOLDER]: { 'git symbolic-ref HEAD': { stdout: `refs/heads/${UPPER}\n` } } }

/** The host's timer, which the test types do not declare. */
declare const setTimeout: (callback: () => void, ms: number) => unknown

/** Lets every step that is not waiting on a held command run: a pause longer than the fake host's own hops. */
async function settle(): Promise<void> {
  await new Promise<void>(resolve => setTimeout(resolve, 20))
}

test('run_tasks that names the session plan runs it as registered: a unit waits for the review of the branch it depends on', async ($, on) => {
  const byPlan = await start($, on, registeredPlan(UPPER_FOLDER), {}, { bottom: tick(REGISTERED, 'T1') })

  await $.tool.call({ tool: RUN, plan: COPY })

  expect(byPlan.spawns.map(spawn => spawn.description)).toEqual(['Escape'])
})

test('run_tasks that names the worktree of the session plan runs it as registered too', async ($, on) => {
  const trace = await start($, on, registeredPlan(UPPER_FOLDER), { dirs: DOCS_DIRS }, { bottom: tick(REGISTERED, 'T1') })

  await $.tool.call({ tool: RUN, worktree: FOLDER })

  expect(trace.spawns.map(spawn => spawn.description)).toEqual(['Escape'])
})

test('a plan the call names is refused until the person approved it, for both tools', async ($, on) => {
  const trace = await start($, on, { ...registeredPlan(), approved: null })
  const refusal = `The plan ${SLUG} is not approved yet.`

  expect((await $.tool.call({ tool: RUN, plan: COPY })).text).toBe(refusal)
  expect((await $.tool.call({ tool: DONE, plan: COPY, task: 'T1' })).text).toBe(refusal)
  expect(trace.files.get(COPY)).toBe(REGISTERED)
})

test('a plan of another session is refused for both tools, saying whose, and nothing is ticked or started', async ($, on) => {
  const trace = await start($, on, { ...registeredPlan(), session: 's2' })

  expect((await $.tool.call({ tool: RUN, plan: COPY })).text).toBe(`The plan ${SLUG} belongs to another session (s2).`)
  expect((await $.tool.call({ tool: DONE, plan: COPY, task: 'T1' })).text).toBe(`The plan ${SLUG} belongs to another session (s2).`)
  expect(trace.files.get(COPY)).toBe(REGISTERED)
  expect(trace.spawns).toEqual([])
})

test('a registry that cannot be read refuses a call that names a plan, as it refuses one that does not', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  trace.store.set(itemsKey(ROOT), { version: 2, items: [] })

  expect((await $.tool.call({ tool: RUN, plan: COPY })).text).toContain('does not read')
  expect((await $.tool.call({ tool: DONE, plan: COPY, task: 'T1' })).text).toContain('does not read')
  expect(trace.files.get(COPY)).toBe(REGISTERED)
})

test('empty plan and worktree fields name nothing, for task_done as for run_tasks', async ($, on) => {
  const trace = await start($, on, registeredPlan())

  expect((await $.tool.call({ tool: DONE, task: 'T1', plan: '', worktree: ' ' })).result).toBe('Ticked T1.')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1'))
})

test('a subagent can neither start units nor tick a task', async ($, on) => {
  const trace = await start($, on, registeredPlan())
  const run = await $.tool.call({ tool: RUN, agentId: 'a1' })
  const done = await $.tool.call({ tool: DONE, task: 'T1', agentId: 'a1' })

  expect(run.text).toContain('belong to the lead')
  expect(done.text).toContain('belong to the lead')
  expect(trace.spawns).toEqual([])
  expect(trace.files.get(COPY)).toBe(REGISTERED)
})

test('a worktree with another branch checked out gets no unit, and its plan is not committed', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { commandsIn: UPPER_HEAD }, { bottom: tick(REGISTERED, 'T1') })
  const reply = await $.tool.call({ tool: RUN })
  const done = await $.tool.call({ tool: DONE, task: 'T3' })

  expect(trace.spawns).toEqual([])
  expect(reply.result).toContain(`Not started: T3: ${FOLDER} is listed as the worktree of ${BOTTOM}, but it has refs/heads/${UPPER} checked out.`)
  expect(done.result).toContain(`Every task of ${BOTTOM} is ticked, but the plan could not be committed there, so the tick stays: ${FOLDER} is listed as the worktree of ${BOTTOM}`)
  expect(changed(trace.calls)).toEqual([])
})

test('a worktree whose folder is gone is refused naming work branch, not handed to an agent', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { dirs: { [UPPER_FOLDER]: [] } }, { bottom: null })
  const reply = await $.tool.call({ tool: RUN })

  expect(trace.spawns).toEqual([])
  expect(reply.result).toContain(`Not started: T1: the worktree of ${BOTTOM} at ${FOLDER} is gone: make it again with work, action branch`)
})

test('a unit that waits is listed as waiting although its branch has no worktree yet, named or not', async ($, on) => {
  await start($, on, registeredPlan())

  expect((await $.tool.call({ tool: RUN, tasks: ['T2'] })).result).toContain('Waiting on dependencies: T2 (after T1)')
  expect((await $.tool.call({ tool: RUN })).result).toContain('Waiting on dependencies: T3 (after T1), T2 (after T1)')
})

test('a run whose prompt named its worktree stays in it when its agent reads the plan elsewhere', async ($, on) => {
  await start($, on, registeredPlan())
  const first = await openTab($, 'tasks')

  await first.unmount()
  await spawnImplementer($, `Plan: ${DRAFT}\nBuild T1 of the plan`, 'Writer', FOLDER)
  await $.tool.call({ tool: 'Read', file_path: `${UPPER_FOLDER}/src/read.ts`, agentId: 'a1' })

  const ui = await openTab($, 'tasks')
  const shown = (await ui.findAll({ type: 'Text' })).map(text => text.text)

  expect(shown).toContain(' · working · junior')
  expect(shown.map(text => text.trim())).toContain('junior · Read')
  await ui.unmount()
})

test('a commit that failed is made when task_done is called again on the same task', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { commands: { 'git commit': { exitCode: 1, stderr: 'hook refused' } } }, { bottom: tick(REGISTERED, 'T1') })

  expect((await $.tool.call({ tool: DONE, task: 'T3' })).result).toContain('could not be committed there, so the tick stays')

  trace.commands['git commit'] = {}

  expect((await $.tool.call({ tool: DONE, task: 'T3' })).result).toBe(`T3 was already ticked. Every task of ${BOTTOM} is ticked: the plan is committed on it.`)
  expect(changed(trace.calls)).toEqual([COMMIT, COMMIT])
})

test('the commit takes the plan as the file stands and writes nothing', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { unwritable: [`${COPY}.tmp`] }, { bottom: tick(REGISTERED, 'T1') })

  expect((await $.tool.call({ tool: DONE, task: 'T3' })).result).toBe(`Ticked T3. Every task of ${BOTTOM} is ticked: the plan is committed on it.`)
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))
})

test('a task_done waits for the one before it, its commit included: the second tick is not written while the first commit is held', async ($, on) => {
  let release = () => {}
  const held = new Promise<void>(resolve => {
    release = resolve
  })
  const trace = await start($, on, registeredPlan(UPPER_FOLDER), { holds: { 'git add': held } }, { bottom: tick(REGISTERED, 'T1') })
  const first = $.tool.call({ tool: DONE, task: 'T3' })

  await settle()

  const second = $.tool.call({ tool: DONE, task: 'T2' })

  await settle()
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))
  expect(trace.files.get(UPPER_COPY)).toBe(REGISTERED)
  release()
  expect((await first).result).toBe(`Ticked T3. Every task of ${BOTTOM} is ticked: the plan is committed on it.`)
  expect((await second).result).toBe('Ticked T2. Every task of feat/export-ui is ticked: the plan is committed on it.')
  expect(trace.files.get(UPPER_COPY)).toBe(tick(REGISTERED, 'T2'))
})

test('a copy a link leads to another plan of its worktree is refused by both tools, and nothing is ticked', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { files: { [OTHER_COPY]: tick(REGISTERED, 'T1') }, links: { [COPY]: OTHER_COPY } })
  const run = await $.tool.call({ tool: RUN })
  const done = await $.tool.call({ tool: DONE, task: 'T1' })

  expect(run.text).toContain(`${COPY} is not the plan ${SLUG}: a link leads it to ${OTHER_COPY}.`)
  expect(done.text).toContain(`${COPY} is not the plan ${SLUG}: a link leads it to ${OTHER_COPY}.`)
  expect(trace.files.get(OTHER_COPY)).toBe(tick(REGISTERED, 'T1'))
  expect(trace.spawns).toEqual([])
})

test('a draft reached through a link is refused by both tools', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { files: { [ELSEWHERE]: REGISTERED }, links: { [DRAFT]: ELSEWHERE } })

  expect((await $.tool.call({ tool: RUN })).text).toContain(`${DRAFT} is not the draft of ${SLUG}: a link leads it elsewhere.`)
  expect((await $.tool.call({ tool: DONE, task: 'T4' })).text).toContain(`${DRAFT} is not the draft of ${SLUG}: a link leads it elsewhere.`)
  expect(trace.files.get(ELSEWHERE)).toBe(REGISTERED)
})

test('a plan written nowhere is refused by run_tasks', async ($, on) => {
  const draft = `${ROOT}/.tasks/drafts/${SLUG}/lost.md`

  await start($, on, { ...registeredPlan(), draft }, {}, { draft: null, bottom: null, upper: null })

  expect((await $.tool.call({ tool: RUN })).text).toBe(`The plan ${SLUG} is written nowhere: ${draft} and its copies are missing.`)
})

test('a plan that cannot be read once its last task is ticked is reported, and the tick stays', async () => {
  const unreadable = { fs: { read: async () => Promise.reject(new Error('read failed: EIO')), stat: async (path: string) => ({ realPath: path }) } } as unknown as EngineInterface
  const branch = { name: BOTTOM, tasks: ['T1', 'T3'], worktree: FOLDER, pull: null }
  const ticking = { target: { worktree: FOLDER, planPath: COPY, realPath: COPY }, commit: { repo: ROOT, branch, slug: SLUG, worktree: FOLDER } }

  expect(await commitLastTick(unreadable, ticking)).toBe(` The plan could not be read to commit it on ${BOTTOM}, so the tick stays: read failed: EIO`)
})

test('a link named alias to the plan of another session is refused by both tools, and nothing is ticked or started', async ($, on) => {
  const trace = await start($, on, { ...registeredPlan(), session: 's2' }, { links: { [ALIAS]: COPY }, files: { [ALIAS]: REGISTERED } })
  const refusal = `The plan ${SLUG} belongs to another session (s2).`

  expect((await $.tool.call({ tool: RUN, plan: ALIAS })).text).toBe(refusal)
  expect((await $.tool.call({ tool: DONE, plan: ALIAS, task: 'T1' })).text).toBe(refusal)
  expect(trace.files.get(COPY)).toBe(REGISTERED)
  expect(trace.spawns).toEqual([])
})

test('a link named alias to an unapproved plan of this session is refused by both tools', async ($, on) => {
  const trace = await start($, on, { ...registeredPlan(), approved: null }, { links: { [ALIAS]: COPY }, files: { [ALIAS]: REGISTERED } })
  const refusal = `The plan ${SLUG} is not approved yet.`

  expect((await $.tool.call({ tool: RUN, plan: ALIAS })).text).toBe(refusal)
  expect((await $.tool.call({ tool: DONE, plan: ALIAS, task: 'T1' })).text).toBe(refusal)
  expect(trace.files.get(COPY)).toBe(REGISTERED)
})

test('a link named alias to the plan of this session goes the registered route: a task of no branch is ticked in the draft', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { links: { [ALIAS]: COPY }, files: { [ALIAS]: REGISTERED } })

  expect((await $.tool.call({ tool: DONE, plan: ALIAS, task: 'T4' })).result).toBe('Ticked T4.')
  expect(trace.files.get(DRAFT)).toBe(tick(REGISTERED, 'T4'))
  expect(trace.files.get(COPY)).toBe(REGISTERED)
})

test('a failure after the tick is reported as one: the tick stays and the reply says why', async ($, on) => {
  const trace = await start($, on, registeredPlan(), { existsFails: { [FOLDER]: 'exists failed: EIO' } }, { bottom: tick(REGISTERED, 'T1') })
  const done = await $.tool.call({ tool: DONE, task: 'T3' })

  expect(done.result).toContain(`Ticked T3. The plan could not be committed on ${BOTTOM}, so the tick stays: `)
  expect(done.result).toContain('exists failed: EIO')
  expect(trace.files.get(COPY)).toBe(tick(REGISTERED, 'T1', 'T3'))
  expect(changed(trace.calls)).toEqual([])
})
