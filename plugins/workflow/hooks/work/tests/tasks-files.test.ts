import { expect, test } from 'claude-code/testing'

import { parsePlan } from '../plan'
import { filesOf, taskBlocks } from '../tasks/files'
import { lines } from './fixtures'

test('a wrapped task is one block', () => {
  const text = lines(
    '- [ ] **T1 — Parse** — tier: junior; files: `a.ts`,',
    '  `b.ts`; done when: tests pass',
    '- [x] **T2 — Show** — files: `c.ts`',
  )

  expect([...taskBlocks(text).keys()]).toEqual(['T1', 'T2'])
  expect(taskBlocks(text).get('T1')).toEqual('- [ ] **T1 — Parse** — tier: junior; files: `a.ts`, `b.ts`; done when: tests pass')
  expect(taskBlocks(text).get('T2')).toEqual('- [x] **T2 — Show** — files: `c.ts`')
})

test('the key of a block is the ID its task has, whatever the line looks like', () => {
  const text = lines('- [ ] **T1 — Parse**', '- [ ] **T2 —**', '- [ ] **T3 - Plain dash**', '- [ ] **Review** — passes')

  expect([...taskBlocks(text).keys()]).toEqual(parsePlan('', text).tasks.map(task => task.id))
})

test('a step is its own block', () => {
  const text = lines(
    '- [ ] **T1 — Parse** — done when: x',
    '  - [ ] **T1.1 — Lexer** — files: `lex.ts`;',
    '    done when: y',
    '  - [ ] **T1.2 — Parser**',
  )

  expect(taskBlocks(text).get('T1')).toEqual('- [ ] **T1 — Parse** — done when: x')
  expect(taskBlocks(text).get('T1.1')).toEqual('- [ ] **T1.1 — Lexer** — files: `lex.ts`; done when: y')
  expect(taskBlocks(text).get('T1.2')).toEqual('- [ ] **T1.2 — Parser**')
})

test('a blank or shallower line ends a block', () => {
  const text = lines(
    '- [ ] **T1 — A** — files: `a.ts`',
    '',
    '  Not part of it.',
    '- [ ] **Review** — passes',
    'After.',
  )

  expect(taskBlocks(text).get('T1')).toEqual('- [ ] **T1 — A** — files: `a.ts`')
  expect(taskBlocks(text).get('Review')).toEqual('- [ ] **Review** — passes')
})

test('a fenced example is no block', () => {
  const text = lines('```markdown', '- [ ] **T9 — example**', '```', '- [ ] **T1 — real**')

  expect([...taskBlocks(text).keys()]).toEqual(['T1'])
})

test('files are the code spans after files: up to the first semicolon', () => {
  expect(filesOf('files: `a.ts`, `b/c.ts`; done when: y')).toEqual(['a.ts', 'b/c.ts'])
})

test('files take the spans of a prose list and skip the words around them', () => {
  expect(filesOf('files: new `gate/` (tool, model), `records.ts`; reuse: `fingerprint`')).toEqual(['gate/', 'records.ts'])
})

test('a brace group in a file span expands to one path per item', () => {
  expect(filesOf('files: `plugins/forge/hooks/grants/{spec,intent,model}.ts`, forge grant skill')).toEqual([
    'plugins/forge/hooks/grants/spec.ts',
    'plugins/forge/hooks/grants/intent.ts',
    'plugins/forge/hooks/grants/model.ts',
  ])
})

test('a brace group trims its items and drops empty ones', () => {
  expect(filesOf('files: `hooks/{a, b}.ts`, `x/{a,}.ts`')).toEqual(['hooks/a.ts', 'hooks/b.ts', 'x/a.ts'])
})

test('a block without files: names no files', () => {
  expect(filesOf('tier: standard; done when: `x` passes')).toEqual([])
})

test('text in parentheses after a file span is not a file', () => {
  expect(filesOf('files: `a.ts` (beside T1.2)')).toEqual(['a.ts'])
})

test('a reuse list before files: is not read as files', () => {
  expect(filesOf('reuse: `old.ts`; files: `a.ts`')).toEqual(['a.ts'])
})

test('a file named twice is listed once', () => {
  expect(filesOf('files: `a.ts`, `a.ts`')).toEqual(['a.ts'])
})

const WRAPPED = lines(
  '- [ ] **T1 — A title that is so long',
  '  it wraps** — tier: senior; depends on: T0;',
  '  files: `a.ts`; done when: x',
  '  - [ ] **T1.1 — A step whose',
  '    title wraps too** — tier: junior; files: `b.ts`; done when: y',
  '- [ ] **T2 — Next** — done when: z',
)

test('a task and a step whose bold title wraps are read with their tier, dependencies and files', () => {
  const plan = parsePlan('', WRAPPED)

  expect(plan.tasks.map(({ id, title, tier, dependsOn, parent }) => ({ id, title, tier, dependsOn, parent }))).toEqual([
    { id: 'T1', title: 'A title that is so long it wraps', tier: 'senior', dependsOn: ['T0'], parent: null },
    { id: 'T1.1', title: 'A step whose title wraps too', tier: 'junior', dependsOn: [], parent: 'T1' },
    { id: 'T2', title: 'Next', tier: 'standard', dependsOn: [], parent: null },
  ])
  expect(plan.files.get('T1')).toEqual(['a.ts'])
  expect(plan.files.get('T1.1')).toEqual(['b.ts'])
})

test('a bold title does not join a blank line, a line that is not indented past it, or a task line', () => {
  const text = lines('- [ ] **T1 — Open', '', '  closes** — done when: x', '- [ ] **T2 — Open', '- [ ] **T3 — Fine** — done when: y')

  expect(parsePlan('', text).tasks.map(task => task.id)).toEqual(['T3'])
})

test('a bold title does not join an unindented line that closes the bold', () => {
  const text = lines('- [ ] **T1 — Open', 'closes** — done when: x', '- [ ] **T3 — Fine** — done when: y')

  expect(parsePlan('', text).tasks.map(task => task.id)).toEqual(['T3'])
})

test('a bold title that never closes is not closed by the bold of the next line, whether that opens or also closes', () => {
  for (const note of ['**Note:** done when: x', '**Note** done when: x', '**Note: done when: x']) {
    const text = lines('- [ ] **T1 — Title; tier: junior; files: `a.ts`', `  ${note}`, '- [ ] **T2 — Next** — tier: senior; done when: y')

    expect(parsePlan('', text).tasks.map(({ id, tier }) => ({ id, tier }))).toEqual([{ id: 'T2', tier: 'senior' }])
  }
})

test('a bold title that wraps and has bold of its own below it closes at the first closing ** after a non-space', () => {
  const text = lines('- [ ] **T1 — A title that', '  wraps** — tier: senior; done when: **x**')

  expect(parsePlan('', text).tasks).toMatchObject([{ id: 'T1', title: 'A title that wraps', tier: 'senior' }])
})
