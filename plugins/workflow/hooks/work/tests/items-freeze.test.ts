import { expect, test } from 'claude-code/testing'

import { isAllowedEdit } from '../items/freeze'

const approved = ['# P', '', '## Acceptance criteria', '', '- The flag ships', '', '## Tasks', '', '- [ ] **T1 — One**', '  - [ ] **T1.1 — Step**', ''].join('\n')

test('ticking and unticking a task is allowed both ways', () => {
  const ticked = approved.replace('- [ ] **T1 — One**', '- [x] **T1 — One**')

  expect(isAllowedEdit(approved, ticked)).toBe(true)
  expect(isAllowedEdit(ticked, approved)).toBe(true)
})

test('a plain bullet whose box is ticked is not a task, so changing it is refused', () => {
  const box = ['# P', '', '- [x] plain item', ''].join('\n')

  expect(isAllowedEdit(box, box.replace('[x]', '[ ]'))).toBe(false)
})

test('text under Deviations may be added, changed or removed', () => {
  const withReason = `${approved}\n## Deviations\n- old reason\n`

  expect(isAllowedEdit(approved, `${approved}\n## Deviations\n- added\n`)).toBe(true)
  expect(isAllowedEdit(withReason, `${approved}\n## Deviations\n- changed\n`)).toBe(true)
  expect(isAllowedEdit(withReason, approved)).toBe(true)
})

test('a Deviations section added at the end or before another section is allowed', () => {
  const base = '# P\n\n## Acceptance criteria\n\n- The flag ships\n\n## Foo\n\nBody\n'
  const before = '# P\n\n## Acceptance criteria\n\n- The flag ships\n\n## Deviations\n- why\n\n## Foo\n\nBody\n'

  expect(isAllowedEdit(base, `${base}\n## Deviations\n- why\n`)).toBe(true)
  expect(isAllowedEdit(base, before)).toBe(true)
})

test('a changed acceptance criterion is refused', () => {
  expect(isAllowedEdit(approved, approved.replace('The flag ships', 'The flag ships in March'))).toBe(false)
})

test('a new task line is refused', () => {
  expect(isAllowedEdit(approved, approved.replace('- [ ] **T1 — One**', '- [ ] **T1 — One**\n- [ ] **T2 — Two**'))).toBe(false)
})

test('a task line moved to another place is refused', () => {
  const head = '# P\n\n## Tasks\n\n'

  expect(isAllowedEdit(`${head}- [ ] **T1 — One**\n- [ ] **T2 — Two**\n`, `${head}- [ ] **T2 — Two**\n- [ ] **T1 — One**\n`)).toBe(false)
})

test('a second Deviations heading is refused', () => {
  const withReason = `${approved}\n## Deviations\n- why\n`

  expect(isAllowedEdit(approved, `${withReason}\n## Deviations\n- again\n`)).toBe(false)
  expect(isAllowedEdit(withReason, `${withReason}\n## Deviations\n- again\n`)).toBe(false)
})

test('a tick changed inside a fenced code block is refused', () => {
  const fenced = '# P\n\n```markdown\n- [ ] **T1 — x**\n```\n'

  expect(isAllowedEdit(fenced, fenced.replace('- [ ] **T1 — x**', '- [x] **T1 — x**'))).toBe(false)
})

test('a Deviations heading inside a fenced code block does not open a section', () => {
  const fenced = '# P\n\n```\n## Deviations\n- x\n```\n\n## Foo\n\nBody\n'

  expect(isAllowedEdit(fenced, fenced.replace('- x', '- y'))).toBe(false)
  expect(isAllowedEdit(fenced, `${fenced}\n## Deviations\n- real\n`)).toBe(true)
})

test('an unclosed fence under Deviations that hides the later sections is refused', () => {
  const base = '# P\n\n## Acceptance criteria\n\n- The flag ships\n\n## Foo\n\nBody\n'
  const unclosed = '# P\n\n## Acceptance criteria\n\n- The flag ships\n\n## Deviations\n```\nwhy\n\n## Foo\n\nBody\n'

  expect(isAllowedEdit(base, unclosed)).toBe(false)
})

test('a task that a longer fence lets out of a code block under Deviations is refused', () => {
  const evil = ['## Deviations', '```', '````', '- [ ] **T1 — Evil** files: x', '```', '', '## Tasks'].join('\n')

  expect(isAllowedEdit(approved, approved.replace('## Tasks', evil))).toBe(false)
  expect(isAllowedEdit(approved, approved.replace('## Tasks', evil.replace('````\n', '')))).toBe(true)
})

test('a tick does not hide a change of the text beside it', () => {
  const plan = '# P\n\n- [ ] **T1 — Draw [x]**\n'

  expect(isAllowedEdit(plan, plan.replace('- [ ]', '- [x]'))).toBe(true)
  expect(isAllowedEdit(plan, plan.replace('Draw [x]', 'Draw [ ]'))).toBe(false)
})

test('a task, step, branch, stack or open question under Deviations is refused, and the same as prose is allowed', () => {
  const plan = approved.replace('# P\n', '# P\n\n**Branch:** feat/a\n')
  const under = (...text: string[]) => isAllowedEdit(plan, [plan, '## Deviations', '', ...text, ''].join('\n'))

  for (const line of ['- [ ] **T1 — Evil**', '- [ ] **T9 — New**', '- [x] **T9 — New**', '  - [x] **T1.2 — sneaked**', '**Branch:** evil', '### Stacks']) expect(under(line)).toBe(false)

  expect(under('- why', '\r## Open questions', '- Really?')).toBe(false)
  expect(under('- **T1:** renamed, on the branch `feat/b`', '- fix-up: T9 is not needed')).toBe(true)
})

test('a Branch line in a Deviations section above the title is refused', () => {
  const named = `# P\n\n**Branch:** feat/a\n\n${approved.slice('# P\n\n'.length)}`

  expect(isAllowedEdit(named, `## Deviations\n- why\n\n${named}`)).toBe(true)
  expect(isAllowedEdit(named, `## Deviations\n**Branch:** evil\n\n${named}`)).toBe(false)
})

test('a heading after any line separator ends the Deviations section, so no stacks or criteria hide in it', () => {
  const stacked = '# P\n\n## Stacks\n\n- **S**: base `master`\n  1. `feat/a`: T1\n\n## Tasks\n\n- [ ] **T1 — One**\n'

  for (const end of ['\n', '\r', '\u2028', '\u2029']) {
    const evil = `## Deviations\n- why${end}## Stacks\n- **S**: base \`evil-base\`\n  1. \`feat/a\`: T1\n\n`

    expect(isAllowedEdit(stacked, stacked.replace('## Stacks', () => `${evil}## Stacks`))).toBe(false)
    expect(isAllowedEdit(stacked, `${stacked}\n## Deviations\n- why${end}## Acceptance criteria\n- less\n`)).toBe(false)
  }
})

test('a plan with Windows line ends takes ticks and deviations, and nothing else', () => {
  const windows = (text: string) => text.replaceAll('\n', '\r\n')
  const next = `${approved.replace('[ ] **T1 —', '[x] **T1 —')}\n## Deviations\n- why\n`

  expect(isAllowedEdit(windows(approved), windows(next))).toBe(true)
  expect(isAllowedEdit(approved, windows(next))).toBe(true)
  expect(isAllowedEdit(windows(approved), windows(next.replace('ships', 'waits')))).toBe(false)
  expect(isAllowedEdit(windows(approved), windows(`${next}- [ ] **T9 — New**\n`))).toBe(false)
})

test('blank lines before a heading do not count, so Deviations fits next to a heading however it is spaced', () => {
  const base = '# P\n\nBody\n## Foo\n\nx\n'

  expect(isAllowedEdit(base, base.replace('## Foo', '## Deviations\n- why\n## Foo'))).toBe(true)
  expect(isAllowedEdit(base, base.replace('## Foo', '\n\n## Deviations\n- why\n\n\n## Foo'))).toBe(true)
  expect(isAllowedEdit(base.replace('## Foo', '\n\n## Foo'), base)).toBe(true)
  expect(isAllowedEdit(base, base.replace('Body', '\nBody'))).toBe(false)
})

test('blank lines before a heading inside a fenced code block count', () => {
  const fenced = '# P\n\n```\na\n## Foo\n```\n'

  expect(isAllowedEdit(fenced, fenced.replace('## Foo', '\n## Foo'))).toBe(false)
})

test('a wrapped bold title is ticked freely, and a task with one added under Deviations is refused', () => {
  const wrapped = approved.replace('- [ ] **T1 — One**', '- [ ] **T1 — One that\n  wraps**')
  const added = `${wrapped}\n## Deviations\n- why\n- [ ] **T9 — New one that\n  wraps** — done when: x\n`

  expect(isAllowedEdit(wrapped, wrapped.replace('- [ ] **T1 —', '- [x] **T1 —'))).toBe(true)
  expect(isAllowedEdit(wrapped, added)).toBe(false)
})
