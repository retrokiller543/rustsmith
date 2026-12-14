import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { BRANCH, fakeHost, NO_FORGE } from './fixtures'
import { openTab, spawnImplementer, startSession, texts } from './session-kit'
import { row } from './tasks-tab-kit'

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

test('the tasks tab nests steps under their task and holds a step back until its task may start', async ($, on) => {
  fakeHost(on, {
    commands: NO_FORGE,
    plans: { '2026-12-05-tz': PLAN },
  })
  await startSession($)

  const ui = await openTab($, 'tasks')
  const drawn = await texts(ui)
  const leadOf = (title: string) => drawn[drawn.indexOf(title) - 1]

  expect(leadOf('T1 offsets')).toBe('  ○ ')
  expect(leadOf('T1.1 OffsetError')).toBe('    ◑ ')
  expect((await ui.find({ type: 'Text', text: /2026-12-05-tz/ }))?.text).toBe(' · 2026-12-05-tz')
  expect((await ui.find({ type: 'Text', text: /^ \d+\/\d+ complete$/ }))?.text).toBe(' 0/2 complete')
  expect(await row(ui, 'T1')).toBe('○ T1 offsets not started')
  expect(await row(ui, 'T1.1')).toBe('◑ T1.1 OffsetError built')
  expect(await row(ui, 'T1.2')).toBe('○ T1.2 parse_offset not started')
  expect(await row(ui, 'T2.1')).toBe('○ T2.1 parse the flag after T1')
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

  expect(await row(ui, 'T1.2')).toMatch(/^● /)
  expect(await row(ui, 'T1')).toMatch(/^● /)
  expect(await row(ui, 'T1.3')).toMatch(/^○ /)
  expect(await row(ui, 'T2')).toMatch(/^○ /)
  await ui.unmount()
})
