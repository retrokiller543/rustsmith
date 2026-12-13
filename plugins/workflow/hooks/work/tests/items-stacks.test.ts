import { expect, test } from 'claude-code/testing'

import { parseStacks } from '../items/stacks'

const BASE = 'master'

const TASKS = [
  '## Tasks',
  '',
  '- [ ] **T1 — Gate rows**',
  '- [ ] **T2 — Registry**',
  '  - [ ] **T2.1 — Step of T2**',
  '- [ ] **T3 — Tool**',
  '- [ ] **T10 — Check**',
  '- [ ] **Review**',
]

const plan = (section: string[] | null, branch: string | null = 'fix/workflow/42-gate-rows') => [
  '# P',
  '',
  ...(branch === null ? [] : [`**Branch:** ${branch}`, '']),
  ...(section === null ? [] : ['## Stacks', '', ...section, '']),
  ...TASKS,
].join('\n')

const EXAMPLE = [
  '- **Stack 1**: base `master`',
  '  1. `fix/workflow/42-gate-rows`: T1',
  '  2. `feat/workflow/42-plan-registry`: T2, T3',
  '- **No branch**: T10',
]

test('the example section gives one stack with two branches, and T10 is placed', () => {
  const stacks = parseStacks(plan(EXAMPLE), BASE)

  expect(stacks).toEqual([
    {
      name: 'Stack 1',
      base: 'master',
      branches: [
        { name: 'fix/workflow/42-gate-rows', tasks: ['T1'], worktree: null, pull: null },
        { name: 'feat/workflow/42-plan-registry', tasks: ['T2', 'T3'], worktree: null, pull: null },
      ],
    },
  ])
})

test('two stacks each keep their own base and branches', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1',
    '- **Stack 2**: base `feat/other`',
    '  1. `feat/workflow/42-plan-registry`: T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual([
    { name: 'Stack 1', base: 'master', branches: [{ name: 'fix/workflow/42-gate-rows', tasks: ['T1'], worktree: null, pull: null }] },
    { name: 'Stack 2', base: 'feat/other', branches: [{ name: 'feat/workflow/42-plan-registry', tasks: ['T2', 'T3'], worktree: null, pull: null }] },
  ])
})

test('a stack header without a base takes the default base', () => {
  const text = plan([
    '- **Stack 1**',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, 'develop')).toEqual([
    {
      name: 'Stack 1',
      base: 'develop',
      branches: [{ name: 'fix/workflow/42-gate-rows', tasks: ['T1', 'T2', 'T3'], worktree: null, pull: null }],
    },
  ])
})

test('no section gives one stack on the default base, with the Branch line and every top-level task', () => {
  expect(parseStacks(plan(null), 'develop')).toEqual([
    {
      name: 'Stack 1',
      base: 'develop',
      branches: [{ name: 'fix/workflow/42-gate-rows', tasks: ['T1', 'T2', 'T3', 'T10'], worktree: null, pull: null }],
    },
  ])
})

test('no section and no Branch line is refused', () => {
  expect(parseStacks(plan(null, null), BASE)).toContain('no **Branch:** line')
})

test('a Stacks section inside a code fence is ignored', () => {
  const text = [
    '# P',
    '',
    '**Branch:** fix/workflow/42-gate-rows',
    '',
    '```markdown',
    '## Stacks',
    '',
    '- **Stack 1**: base `master`',
    '  1. `other/branch`: T1',
    '```',
    '',
    ...TASKS,
  ].join('\n')

  expect(parseStacks(text, BASE)).toEqual([
    { name: 'Stack 1', base: 'master', branches: [{ name: 'fix/workflow/42-gate-rows', tasks: ['T1', 'T2', 'T3', 'T10'], worktree: null, pull: null }] },
  ])
})

test('a task under two branches is refused by name', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2',
    '  2. `feat/workflow/42-plan-registry`: T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('"T2" is under more than one branch')
})

test('a task listed under a branch and under No branch is refused by name', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3, T10',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('"T10" is under more than one branch')
})

test('a task the plan does not have is refused by name', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3, T9',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('"T9" is not a task of the plan')
})

test('a top-level task placed nowhere is refused by name, and the reply says where it may go', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('"T3" is under no branch; place it on a branch or list it under **No branch**')
})

test('a step named in a branch is refused, since a branch holds whole tasks', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2.1, T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('"T2.1" is a step; a branch holds whole tasks')
})

test('a branch named twice, also across stacks, is refused by name', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1',
    '- **Stack 2**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('the branch "fix/workflow/42-gate-rows" is named twice')
})

test('a stack without branches is refused by name', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '- **Stack 2**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('the stack "Stack 1" has no branches')
})

test('a stack without a base stands on the default one, with or without a colon, and a header of another form is told both', () => {
  const headed = (header: string) => parseStacks(plan([header, '  1. `fix/workflow/42-gate-rows`: T1, T2, T3, T10']), BASE)

  for (const header of ['- **Stack 1**', '- **Stack 1**:', '- **Stack 1**: ']) expect(headed(header)).toMatchObject([{ name: 'Stack 1', base: BASE }])

  expect(headed('- **Stack 1**: on master')).toBe('the stack line "- **Stack 1**: on master" fits no form; write **Name**: base `branch`, or **Name** alone for the default base')
})

test('a line of the section that fits no form is refused, not skipped', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3',
    'Some note about the stack.',
    '- **No branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual('the line "Some note about the stack." fits no form of ## Stacks')
})

test('a section with no stack is refused', () => {
  expect(parseStacks(plan(['Nothing here yet.']), BASE)).toEqual('the line "Nothing here yet." fits no form of ## Stacks')
  expect(parseStacks(plan([]), BASE)).toEqual('the ## Stacks section names no stack')
})

test('a Branch line has to name the bottom branch, the first one of the first stack', () => {
  const refusal = (branch: string) => `the **Branch:** line names "${branch}", not the bottom branch "fix/workflow/42-gate-rows", the first one under ## Stacks`

  for (const branch of ['feat/workflow/42-plan-registry', 'fix/workflow/42-other']) expect(parseStacks(plan(EXAMPLE, branch), BASE)).toBe(refusal(branch))

  expect(parseStacks(plan(EXAMPLE, null), BASE)).toHaveLength(1)
})

test('a top-level task with an ID of another form is refused by name, with and without a section', () => {
  for (const head of ['T2: Two', 'T4.1 — Two', 'T4 Two', 'T2b — Two', 'T2a: Two', 'T2_x — Two', 't2 — Two']) {
    const task = `\n- [ ] **${head}**\n`
    const refusal = `the task "${head === 'T4.1 — Two' ? 'T4.1' : head}" needs a plain ID of its own, written **T1 — Title**`

    expect(parseStacks(plan(EXAMPLE) + task, BASE)).toBe(refusal)
    expect(parseStacks(plan(null) + task, BASE)).toBe(refusal)
  }

  expect(parseStacks(`${plan(null)}\n- [ ] **Release notes**\n- [ ] **Review**\n`, BASE)).toHaveLength(1)
})

test('a task or step ID the plan has twice is refused by name', () => {
  expect(parseStacks(`${plan(null)}\n- [ ] **T3 — Again**`, BASE)).toBe('the plan has more than one task "T3"')
  expect(parseStacks(`${plan(EXAMPLE)}\n  - [ ] **T2.1 — Again**`, BASE)).toBe('the plan has more than one task "T2.1"')
})

test('a task listed twice in one place is refused as that', () => {
  const edited = (from: string, to: string) => parseStacks(plan(EXAMPLE.map(line => line.replace(from, to))), BASE)

  expect(edited(': T1', ': T1, T1')).toBe('"T1" is listed twice under the branch "fix/workflow/42-gate-rows"')
  expect(edited(': T10', ': T10, T10')).toBe('"T10" is listed twice under **No branch**')
})

test('a branch or base git commands cannot take is refused by name', () => {
  const edited = (from: string, to: string) => parseStacks(plan(EXAMPLE.map(line => line.replace(from, to)), null), BASE)

  expect(edited('feat/workflow/42-plan-registry', '--force')).toBe('"--force" is not a plain branch name')
  expect(edited('`master`', '`a b`')).toBe('"a b" is not a plain branch name')
  expect(parseStacks(plan(null, '-x'), BASE)).toBe('"-x" is not a plain branch name')
})

test('a base that is a branch of its own stack is refused, and one of an earlier stack is not', () => {
  const based = (base: string) => parseStacks(plan(['- **A**', '  1. `feat/a`: T1', `- **B**: base \`${base}\``, '  1. `feat/b`: T2', '  2. `feat/c`: T3, T10'], 'feat/a'), BASE)

  expect(based('feat/c')).toBe('"feat/c" is both a branch and the base it would start from')
  expect(based('feat/a')).toHaveLength(2)
  expect(parseStacks(plan(null, BASE), BASE)).toBe(`"${BASE}" is both a branch and the base it would start from`)
})

test('a base that is a branch of a later stack is refused, also in a circle', () => {
  const stacked = (second: string) => parseStacks(plan(['- **A**: base `fix/b`', '  1. `fix/a`: T1', `- **B**: base \`${second}\``, '  1. `fix/b`: T2, T3, T10'], 'fix/a'), BASE)
  const refusal = 'the base "fix/b" of the stack "A" is a branch of a later stack; list that stack first'

  expect(stacked(BASE)).toBe(refusal)
  expect(stacked('fix/a')).toBe(refusal)
})

test('a base is asked for by name when the default branch is not known', () => {
  const asked = 'the default branch of origin is not known here; name the base under ## Stacks'

  expect(parseStacks(plan(null), '')).toContain(asked)
  expect(parseStacks(plan(['- **Stack 1**', '  1. `fix/workflow/42-gate-rows`: T1, T2, T3, T10']), '')).toContain(asked)
  expect(parseStacks(plan(EXAMPLE), '')).toHaveLength(1)
})

test('a heading that reads "stacks" in another form, or a second one, is refused instead of passed over', () => {
  const headed = (heading: string) => parseStacks(plan(EXAMPLE).replace('## Stacks', heading), BASE)

  for (const heading of ['### Stacks', '## stacks', '## STACKS ##', '# Stacks:']) expect(headed(heading)).toBe(`the stacks are read from one heading, written ## Stacks; the plan has "${heading}"`)

  expect(parseStacks(`${plan(EXAMPLE)}\n\n## Stacks\n`, BASE)).toBe('the stacks are read from one heading, written ## Stacks; the plan has "## Stacks" and "## Stacks"')
  expect(headed('## Stacks of work')).toMatchObject([{ base: BASE, branches: [{ tasks: ['T1', 'T2', 'T3', 'T10'] }] }])
})

test('a plan with Windows line ends gives the same stacks', () => {
  expect(parseStacks(plan(EXAMPLE).replaceAll('\n', '\r\n'), BASE)).toEqual(parseStacks(plan(EXAMPLE), BASE))
})

test('a plan without a Stacks section and without a top-level task is refused', () => {
  const text = ['# P', '', '**Branch:** fix/workflow/42-gate-rows', '', '## Tasks', '', '- [ ] **Review**'].join('\n')

  expect(parseStacks(text, BASE)).toEqual('the plan has no tasks')
})

test('a **No branch** label is recognised in any case', () => {
  const text = plan([
    '- **Stack 1**: base `master`',
    '  1. `fix/workflow/42-gate-rows`: T1, T2, T3',
    '- **no branch**: T10',
  ])

  expect(parseStacks(text, BASE)).toEqual([
    { name: 'Stack 1', base: 'master', branches: [{ name: 'fix/workflow/42-gate-rows', tasks: ['T1', 'T2', 'T3'], worktree: null, pull: null }] },
  ])
})
