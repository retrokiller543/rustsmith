import { expect, test } from 'claude-code/testing'

import { checkPlan, MISSING_BRANCH, MISSING_TASKS } from '../tasks/check'
import { lines } from './fixtures'

const BRANCH_LINE = '**Branch:** feat/x'
const NO_DONE_WHEN = '- [ ] **T1 — A** — tier: junior; files: `a.ts`'
const NO_STEP_DONE_WHEN = '  - [ ] **T2.1 — B1** — files: `b.ts`;'

const VALID = lines(
  '# P',
  '',
  BRANCH_LINE,
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — A** — tier: junior; files: `a.ts`; done when: tests pass',
  '- [ ] **T2 — B** — done when: x',
  '  - [ ] **T2.1 — B1** — files: `b.ts`;',
  '    done when: y',
  '- [ ] **Review** — `workflow:review` passes',
)
const WITHOUT_DONE_WHENS = lines(
  '# P',
  '',
  BRANCH_LINE,
  '',
  '## Tasks',
  '',
  NO_DONE_WHEN,
  '- [ ] **T2 — B** — done when: x',
  NO_STEP_DONE_WHEN,
  '- [ ] **Review** — `workflow:review` passes',
)

test('a complete plan passes', () => {
  expect(checkPlan(VALID)).toEqual([])
})

test('no Branch line', () => {
  expect(checkPlan(VALID.replace(`${BRANCH_LINE}\n\n`, ''))).toEqual([MISSING_BRANCH])
  expect(checkPlan(VALID.replace(`${BRANCH_LINE}\n\n`, `\`\`\`\n${BRANCH_LINE}\n\`\`\`\n\n`))).toEqual([MISSING_BRANCH])
})

test('no task lines', () => {
  expect(checkPlan(lines('# P', '', BRANCH_LINE, '', '## Tasks', '', 'None yet.', '- [ ] **Review** — passes'))).toEqual([MISSING_TASKS])
})

test('tasks without a done-when', () => {
  expect(checkPlan(WITHOUT_DONE_WHENS)).toEqual(['a done when on T1, T2.1'])
})

test('everything missing is listed in order', () => {
  expect(checkPlan(WITHOUT_DONE_WHENS.replace(`${BRANCH_LINE}\n\n`, ''))).toEqual([MISSING_BRANCH, 'a done when on T1, T2.1'])
})

test('a bold title that wraps is read, and one that never closes is named', () => {
  const wrapped = VALID.replace('- [ ] **T2 — B**', '- [ ] **T2 — B that\n  wraps**')
  const unclosed = VALID.replace('- [ ] **T2 — B**', '- [ ] **T2 — B never closes')

  expect(checkPlan(wrapped)).toEqual([])
  expect(checkPlan(unclosed)).toEqual(expect.arrayContaining([expect.stringContaining('closing ** on the bold title of "- [ ] **T2 — B never closes — done when: x"')]))
})

test('a bold title that never closes is named when the next line has bold of its own', () => {
  const unclosed = VALID.replace('- [ ] **T2 — B**', '- [ ] **T2 — B; tier: junior; files: `c.ts`\n  **Note:** done when: x')

  expect(checkPlan(unclosed)).toEqual(expect.arrayContaining([expect.stringContaining('closing ** on the bold title of "- [ ] **T2 — B; tier: junior; files: `c.ts`')]))
})
