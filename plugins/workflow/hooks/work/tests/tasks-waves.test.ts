import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { overlaps, pickWave } from '../tasks/waves'

const planOf = (...lines: string[]) => parsePlan('p', lines.join('\n')).tasks

const waveOf = (lines: string[], files: Record<string, string[]>, running: string[] = [], only: string[] | null = null) => {
  const wave = pickWave({ tasks: planOf(...lines), files: new Map(Object.entries(files)), running: new Set(running), only })

  return {
    start: wave.start.map(task => task.id),
    heldBack: wave.heldBack.map(task => task.id),
    waiting: wave.waiting.map(task => task.id),
  }
}

const stepsOfReadyTask = [
  '- [x] **T1 — Parse**',
  '- [ ] **T2 — Show** — depends on: T1',
  '  - [x] **T2.1 — Lexer**',
  '  - [ ] **T2.2 — Parser** — depends on: T2.1',
  '  - [ ] **T2.3 — Printer** — depends on: T2.1',
]

test('disjoint ready units all start', () => {
  const lines = ['- [x] **T1 — Parse**', '- [ ] **T2 — Show** — depends on: T1', '- [ ] **T3 — Save** — depends on: T1']

  expect(waveOf(lines, { T2: ['a.ts'], T3: ['b.ts'] })).toEqual({ start: ['T2', 'T3'], heldBack: [], waiting: [] })
})

test('an overlap with an earlier pick is held back', () => {
  const lines = ['- [ ] **T2 — Show**', '- [ ] **T3 — Save**']
  const files = { T2: ['inbox/store.ts'], T3: ['plugins/workflow/hooks/work/inbox/store.ts'] }

  expect(waveOf(lines, files)).toEqual({ start: ['T2'], heldBack: ['T3'], waiting: [] })
})

test('a step waits on its task\'s dependencies', () => {
  const lines = [
    '- [ ] **T1 — Parse**',
    '- [ ] **T2 — Show** — depends on: T1',
    '  - [ ] **T2.1 — Lexer**',
    '  - [ ] **T2.2 — Parser** — depends on: T2.1',
  ]

  expect(waveOf(lines, { T1: ['a.ts'], 'T2.1': ['b.ts'], 'T2.2': ['c.ts'] })).toEqual({ start: ['T1'], heldBack: [], waiting: ['T2.1', 'T2.2'] })
})

test('steps of a ready task start together', () => {
  expect(waveOf(stepsOfReadyTask, { 'T2.2': ['x.ts'], 'T2.3': ['y.ts'] })).toEqual({ start: ['T2.2', 'T2.3'], heldBack: [], waiting: [] })
})

test('a running unit is skipped and blocks its files', () => {
  const lines = ['- [ ] **T2 — Show**', '- [ ] **T3 — Save**', '- [ ] **T4 — Print**']
  const files = { T2: ['a.ts'], T3: ['a.ts'], T4: ['b.ts'] }

  expect(waveOf(lines, files, ['T2'])).toEqual({ start: ['T4'], heldBack: ['T3'], waiting: [] })
})

test('a unit without files runs alone', () => {
  const pair = ['- [ ] **T2 — Show**', '- [ ] **T3 — Save**']
  const withRunning = ['- [ ] **T2 — Show**', '- [ ] **T5 — Print**']

  expect(waveOf(pair, { T3: ['b.ts'] })).toEqual({ start: ['T2'], heldBack: ['T3'], waiting: [] })
  expect(waveOf(pair, { T2: ['b.ts'] })).toEqual({ start: ['T2'], heldBack: ['T3'], waiting: [] })
  expect(waveOf(withRunning, { T5: ['z.ts'] }, ['T5'])).toEqual({ start: [], heldBack: ['T2'], waiting: [] })
})

test('ticked units and Review are never listed', () => {
  expect(waveOf(['- [x] **T1 — Parse**', '- [ ] **Review** — passes'], {})).toEqual({ start: [], heldBack: [], waiting: [] })
})

test('only picks units, and a task\'s ID picks its steps', () => {
  const lines = [...stepsOfReadyTask, '- [ ] **T3 — Save**']
  const files = { 'T2.2': ['x.ts'], 'T2.3': ['y.ts'], T3: ['z.ts'] }

  expect(waveOf(lines, files, [], ['T2'])).toEqual({ start: ['T2.2', 'T2.3'], heldBack: [], waiting: [] })
  expect(waveOf(lines, files, [], ['T3'])).toEqual({ start: ['T3'], heldBack: [], waiting: [] })
})

test('an unknown dependency does not block', () => {
  expect(waveOf(['- [ ] **T2 — Show** — depends on: T9'], { T2: ['a.ts'] })).toEqual({ start: ['T2'], heldBack: [], waiting: [] })
})

test('overlaps compares whole path segments, a directory as a prefix, and globs', () => {
  expect(overlaps('inbox/store.ts', 'inbox/store.ts')).toBe(true)
  expect(overlaps('inbox/store.ts', 'plugins/workflow/hooks/work/inbox/store.ts')).toBe(true)
  expect(overlaps('register.tsx', 'inbox/register.tsx')).toBe(true)
  expect(overlaps('inbox/store.ts', 'inbox/questions.ts')).toBe(false)
  expect(overlaps('gate/', 'plugins/workflow/hooks/work/gate/tool.ts')).toBe(true)
  expect(overlaps('gate', 'gateway/tool.ts')).toBe(false)
  expect(overlaps('plugins/rules/agents/*.md', 'plugins/rules/agents/reviewer.md')).toBe(true)
  expect(overlaps('agents/*.md', 'agents/reviewer.ts')).toBe(false)
  expect(overlaps('./a.ts', 'a.ts')).toBe(true)
  expect(overlaps('a/b.ts', 'b.ts/a')).toBe(false)
  expect(overlaps('hooks/**/x.ts', 'hooks/a/b/x.ts')).toBe(true)
  expect(overlaps('hooks/**/x.ts', 'hooks/y.ts')).toBe(true)
  expect(overlaps('hooks/**/x.ts', 'docs/x.ts')).toBe(false)
})
