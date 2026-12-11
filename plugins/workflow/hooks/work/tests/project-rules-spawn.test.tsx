import { expect, test } from 'claude-code/testing'

import { fakeHost, TREE, WORKTREE_COMMANDS, type Host, type TestEngine, type TestOn } from './fixtures'
import { spawnReviewer, startSession } from './session-kit'
import { conventions, HEADER, unreadLine } from './project-rules-note'

const REVIEW_PROMPT = `**Worktree:** ${TREE}\nReview the working tree.`
const P1 = '- **P1** Handlers return typed errors. `[review]` (AGENTS.md)'
const P2 = '- **P2** Schema changes ship with a reversible migration. `[manual]` (AGENTS.md)'
const P3 = '- **P3** Handlers never panic. `[review]` (crates/api/AGENTS.md)'
const P4 = '- **P4** Secrets never reach logs. `[review: rules:security-reviewer]` (AGENTS.md)'
const P5 = '- **P5** Guides name their examples. `[review]` (docs/AGENTS.md)'
const COMMANDS: Host['commands'] = {
  'git ls-files --cached': { stdout: 'AGENTS.md\ncrates/api/AGENTS.md\ndocs/AGENTS.md\n' },
  'git diff --name-only HEAD': { stdout: 'crates/api/src/lib.rs\n' },
  'git ls-files --others --exclude-standard': { stdout: '' },
}

function host(on: TestOn, commands: Host['commands'], unreadable: string[]) {
  return fakeHost(on, {
    unreadable,
    commands: {
      ...WORKTREE_COMMANDS,
      ...commands,
    },
    heads: { [TREE]: 'abc' },
    files: {
      [`${TREE}/AGENTS.md`]: [
        '# Project rules',
        '',
        '- **P1** Handlers return typed errors. `[review]`',
        '- **P2** Schema changes ship with a reversible migration. `[manual]`',
        '- **P4** Secrets never reach logs. `[review: rules:security-reviewer]`',
      ].join('\n'),
      [`${TREE}/crates/api/AGENTS.md`]: '- **P3** Handlers never panic. `[review]`\n',
      [`${TREE}/docs/AGENTS.md`]: '- **P5** Guides name their examples. `[review]`\n',
    },
  })
}

async function spawnedPrompt(
  $: TestEngine,
  on: TestOn,
  subagentType: string,
  prompt = REVIEW_PROMPT,
  commands: Host['commands'] = COMMANDS,
  unreadable: string[] = [],
): Promise<string | undefined> {
  const trace = host(on, commands, unreadable)

  await startSession($)
  await spawnReviewer($, subagentType, prompt)

  return trace.spawned[0]
}

function withNote(prompt: string, ...lines: string[]): string {
  return `${prompt}\n\n${[HEADER, ...lines].join('\n')}`
}

test('a rules reviewer gets the rules of the root and the touched nested instruction file, and the conventions line naming them', async ($, on) => {
  expect(await spawnedPrompt($, on, 'rules:reviewer')).toBe(withNote(REVIEW_PROMPT, P1, P2, P3, conventions('AGENTS.md, crates/api/AGENTS.md')))
})

test('a rules reviewer also gets the rules of an instruction file whose directory the prompt names', async ($, on) => {
  const prompt = `${REVIEW_PROMPT}\nReview docs/guide.md too.`

  expect(await spawnedPrompt($, on, 'rules:reviewer', prompt)).toBe(withNote(prompt, P1, P2, P3, P5, conventions('AGENTS.md, crates/api/AGENTS.md, docs/AGENTS.md')))
})

test('a security reviewer gets only the rules tagged for it, and no conventions line', async ($, on) => {
  expect(await spawnedPrompt($, on, 'rules:security-reviewer')).toBe(withNote(REVIEW_PROMPT, P4))
})

test('an implementer is spawned with its prompt unchanged', async ($, on) => {
  expect(await spawnedPrompt($, on, 'workflow:implementer')).toBe(REVIEW_PROMPT)
})

test('a reviewer is spawned with its prompt unchanged when git lists no instruction files', async ($, on) => {
  const commands = { ...COMMANDS, 'git ls-files --cached': { stdout: '' } }

  expect(await spawnedPrompt($, on, 'rules:reviewer', REVIEW_PROMPT, commands)).toBe(REVIEW_PROMPT)
})

test('a reviewer is told to read the instruction files itself when git cannot list them', async ($, on) => {
  const commands = { ...COMMANDS, 'git ls-files --cached': { exitCode: 1 } }

  expect(await spawnedPrompt($, on, 'rust-core:reviewer', REVIEW_PROMPT, commands)).toBe(withNote(REVIEW_PROMPT, unreadLine('git could not list the instruction files')))
})

test('a reviewer is told to read the instruction files itself when git cannot list the touched paths', async ($, on) => {
  const commands = { ...COMMANDS, 'git diff --name-only HEAD': { exitCode: 1 } }

  expect(await spawnedPrompt($, on, 'rules:security-reviewer', REVIEW_PROMPT, commands)).toBe(
    withNote(REVIEW_PROMPT, P4, unreadLine('git could not list the touched paths, so nested instruction files may be missing')),
  )
})

test('a reviewer is told to read the instruction files itself when an instruction file cannot be read', async ($, on) => {
  const unreadable = [`${TREE}/crates/api/AGENTS.md`]

  expect(await spawnedPrompt($, on, 'rules:security-reviewer', REVIEW_PROMPT, COMMANDS, unreadable)).toBe(
    withNote(REVIEW_PROMPT, P4, unreadLine('crates/api/AGENTS.md could not be read')),
  )
})
