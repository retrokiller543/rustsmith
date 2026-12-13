import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { BRANCH, fakeHost, NO_FORGE } from './fixtures'
import { openTab, spawnImplementer, startSession } from './session-kit'

const PLAN = [
  '# Timezone offsets',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — offsets** (GENERAL-2) — done when: `cargo nextest run tz::` passes',
  '  - [x] **T1.1 — OffsetError** — tier: junior; files: `src/tz/error.rs`',
  '  - [ ] **T1.2 — parse_offset** — tier: junior; depends on: T1.1; files: `src/tz/parse.rs`',
  '  - [ ] **T1.3 — format_offset** — tier: junior; depends on: T1.1; files: `src/tz/format.rs`',
  '- [ ] **T2 — the --offset flag** — depends on: T1',
  '  - [ ] **T2.1 — parse the flag** — tier: junior; files: `src/cli.rs`',
  '- [ ] **Review** — workflow:review passes',
].join('\n')

/** The mark before a task row and the details after its title, found by the row's ID. */
async function row(ui: Awaited<ReturnType<typeof openTab>>, id: string) {
  const texts = await ui.findAll({ type: 'Text' })
  const at = texts.findIndex(text => text.text.startsWith(`${id} `))

  return { mark: texts[at - 1]?.text, details: texts[at + 1]?.text }
}

test('steps under a task are read with their parent, and only work units are counted', () => {
  const plan = parsePlan('2026-12-05-tz', PLAN)

  expect(plan.tasks.map(task => [task.id, task.parent])).toEqual([
    ['T1', null],
    ['T1.1', 'T1'],
    ['T1.2', 'T1'],
    ['T1.3', 'T1'],
    ['T2', null],
    ['T2.1', 'T2'],
    ['Review', null],
  ])
  expect(plan.tasks[2]).toEqual({ id: 'T1.2', title: 'parse_offset', done: false, tier: 'junior', dependsOn: ['T1.1'], parent: 'T1' })
  expect([plan.done, plan.total]).toEqual([1, 5])
})

test('the tasks tab nests steps, counts a task by its steps, and holds a step back until its task may start', async ($, on) => {
  fakeHost(on, {
    commands: NO_FORGE,
    plans: { '2026-12-05-tz': PLAN },
  })
  await startSession($)

  const ui = await openTab($, 'tasks')

  expect((await ui.find({ type: 'Text', text: /2026-12-05-tz/ }))?.text).toBe('  2026-12-05-tz · 1/5')
  expect(await row(ui, 'T1')).toEqual({ mark: '  ○ ', details: ' · not started · 1/3 steps' })
  expect(await row(ui, 'T1.1')).toEqual({ mark: '    ◐ ', details: ' · work complete · junior' })
  expect(await row(ui, 'T1.2')).toEqual({ mark: '    ○ ', details: ' · not started · junior' })
  expect(await row(ui, 'T2.1')).toEqual({ mark: '    ○ ', details: ' · not started · junior · after T1' })
  await ui.unmount()
})

const WRAPPED = [
  `**Branch:** ${BRANCH}`,
  '',
  '- [ ] **T1 — offsets** (GENERAL-2)',
  '  tier: senior; depends on: T0',
  '  - [ ] **T1.1 — OffsetError** — files: `src/tz/error.rs`',
  '  - [ ] **T1.2 — parse_offset** — files: `src/tz/parse.rs`;',
  '    depends on: T1.1;',
  '    tier: junior',
  '  - [ ] **T1.3 — format_offset**',
  '',
  '    tier: senior',
  '- [ ] **T2 — flag**',
  'depends on: T1',
].join('\n')

test('a step or task reads tier and depends on from the indented lines under its bold ID', () => {
  const tasks = parsePlan('wrapped', WRAPPED).tasks

  expect(tasks.map(task => [task.id, task.parent, task.tier, task.dependsOn])).toEqual([
    ['T1', null, 'senior', ['T0']],
    ['T1.1', 'T1', 'standard', []],
    ['T1.2', 'T1', 'junior', ['T1.1']],
    ['T1.3', 'T1', 'standard', []],
    ['T2', null, 'standard', []],
  ])
})

test('the lines of a task are its own, and its steps keep their own fields', () => {
  const tasks = parsePlan('wrapped', ['- [ ] **T1 — a**', '  tier: junior', '  - [ ] **T1.1 — b** — depends on: T0'].join('\n')).tasks

  expect(tasks.map(task => [task.id, task.parent, task.tier, task.dependsOn])).toEqual([
    ['T1', null, 'junior', []],
    ['T1.1', 'T1', 'standard', ['T0']],
  ])
})

test('an implementer spawned for a step shows the step and its task as running', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE, plans: { '2026-12-05-tz': PLAN } })
  await startSession($)
  await spawnImplementer($, 'Build T1.2 of the plan', 'parse_offset')

  const ui = await openTab($, 'tasks')

  expect((await row(ui, 'T1.2')).mark).toBe('    ● ')
  expect((await row(ui, 'T1')).mark).toBe('  ● ')
  expect((await row(ui, 'T1.3')).mark).toBe('    ○ ')
  expect((await row(ui, 'T2')).mark).toBe('  ○ ')
  await ui.unmount()
})
