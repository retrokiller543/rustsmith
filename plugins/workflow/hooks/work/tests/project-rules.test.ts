import { expect, test } from 'claude-code/testing'

import type { ProjectRule, ProjectTag } from '../findings/project-rules'
import { isCovering, ownedBy, projectRulesNote, readProjectRules } from '../findings/project-rules'
import { conventions, HEADER, unreadLine } from './project-rules-note'

const rule = (id: string, tag: ProjectTag, file = 'AGENTS.md'): ProjectRule => ({ id, text: `Rule ${id}.`, tag, file })
const RULES = [rule('P1', 'review'), rule('P2', 'manual'), rule('P3', 'review: rules:reviewer'), rule('P4', 'review: rules:security-reviewer')]

test('a numbered bullet is a rule with its id, text and tag, and a fenced or plain bullet is not', () => {
  const text = [
    '# Rules',
    '',
    '- **P1** Handlers return typed errors. `[review]`',
    '- **P2** Schema changes ship with a reversible migration.',
    '  — `[manual]`',
    '- **P4** Secrets never reach logs. `[review: rules:security-reviewer]`',
    '- Keep functions short.',
    '',
    '```markdown',
    '- **P9** Example only. `[review]`',
    '```',
  ].join('\n')

  expect(readProjectRules('AGENTS.md', text)).toEqual([
    { id: 'P1', text: 'Handlers return typed errors. `[review]`', tag: 'review', file: 'AGENTS.md' },
    { id: 'P2', text: 'Schema changes ship with a reversible migration. — `[manual]`', tag: 'manual', file: 'AGENTS.md' },
    { id: 'P4', text: 'Secrets never reach logs. `[review: rules:security-reviewer]`', tag: 'review: rules:security-reviewer', file: 'AGENTS.md' },
  ])
})

test('a rule without a tag is a review rule', () => {
  const text = '- **P5** No tag here.'

  expect(readProjectRules('docs/AGENTS.md', text)).toEqual([{ id: 'P5', text: 'No tag here.', tag: 'review', file: 'docs/AGENTS.md' }])
})

test('a reviewer tag is read as `review: <name>` whatever the spacing after `review:`', () => {
  const text = '- **P6** x — `[review:rules:security-reviewer]`'

  expect(readProjectRules('AGENTS.md', text)).toEqual([{ id: 'P6', text: 'x — `[review:rules:security-reviewer]`', tag: 'review: rules:security-reviewer', file: 'AGENTS.md' }])
  expect(ownedBy('rules:security-reviewer', readProjectRules('AGENTS.md', text)).map(owned => owned.id)).toEqual(['P6'])
})

test('a root instruction file always covers the change', () => {
  expect(isCovering('AGENTS.md', [], '')).toBe(true)
  expect(isCovering('CLAUDE.md', [], '')).toBe(true)
})

test('a nested instruction file covers the change when a touched path or the prompt names its directory', () => {
  expect(isCovering('crates/api/AGENTS.md', ['crates/api/src/lib.rs'], '')).toBe(true)
  expect(isCovering('crates/api/AGENTS.md', [], 'Changed: crates/api/src/routes.rs')).toBe(true)
})

test('a nested instruction file does not cover a change elsewhere', () => {
  expect(isCovering('crates/api/AGENTS.md', ['crates/apix/src/lib.rs'], '')).toBe(false)
  expect(isCovering('crates/api/AGENTS.md', ['x/crates/api/y.rs'], '')).toBe(false)
  expect(isCovering('docs/AGENTS.md', ['src/main.rs'], 'Review src/main.rs')).toBe(false)
})

test('rules:reviewer owns the review, manual and its own tagged rules', () => {
  expect(ownedBy('rules:reviewer', RULES).map(owned => owned.id)).toEqual(['P1', 'P2', 'P3'])
})

test('any other reviewer owns only the rules tagged with its own name', () => {
  expect(ownedBy('rules:security-reviewer', RULES).map(owned => owned.id)).toEqual(['P4'])
  expect(ownedBy('rust-core:reviewer', RULES)).toEqual([])
})

test('rules:reviewer gets its rules and the conventions line naming the instruction files', () => {
  const rules = [rule('P1', 'review', 'AGENTS.md'), rule('P3', 'review', 'crates/api/AGENTS.md')]

  expect(projectRulesNote('rules:reviewer', rules, ['AGENTS.md', 'crates/api/AGENTS.md'])).toBe(
    [
      HEADER,
      '- **P1** Rule P1. (AGENTS.md)',
      '- **P3** Rule P3. (crates/api/AGENTS.md)',
      conventions('AGENTS.md, crates/api/AGENTS.md'),
    ].join('\n'),
  )
})

test('another reviewer gets only its rule lines, with no conventions line', () => {
  const rules = [rule('P1', 'review'), rule('P4', 'review: rules:security-reviewer')]

  expect(projectRulesNote('rules:security-reviewer', rules, ['AGENTS.md'])).toBe(
    [HEADER, '- **P4** Rule P4. (AGENTS.md)'].join('\n'),
  )
})

test('a reviewer with no rule and no conventions gets no note', () => {
  expect(projectRulesNote('rust-core:reviewer', [rule('P1', 'review')], ['AGENTS.md'])).toBe(null)
  expect(projectRulesNote('rules:reviewer', [], [])).toBe(null)
})

test('any reviewer gets a note telling it to read the instruction files itself when something could not be read', () => {
  const note = (subagentType: string) => projectRulesNote(subagentType, [rule('P4', 'review: rules:security-reviewer')], ['AGENTS.md'], ['AGENTS.md could not be read'])
  const unread = unreadLine('AGENTS.md could not be read')

  expect(note('rust-core:reviewer')).toBe([HEADER, unread].join('\n'))
  expect(note('rules:security-reviewer')).toBe([HEADER, '- **P4** Rule P4. (AGENTS.md)', unread].join('\n'))
})
