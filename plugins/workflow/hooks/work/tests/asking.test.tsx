import { expect, test } from 'claude-code/testing'

import { STANDING_ID, STANDING_TEXT, withStanding } from '../inbox/standing'
import { COMMON_DIR_REPLY, EXCLUDE, fakeHost, NO_FORGE, TREE } from './fixtures'
import { startSession } from './session-kit'

const HOST = {
  commands: {
    ...NO_FORGE,
    ...COMMON_DIR_REPLY,
    'git diff HEAD --binary': { stdout: 'diff' },
    'git ls-files --others': { stdout: '' },
    'git rev-parse --show-toplevel': { stdout: `${TREE}\n` },
  },
  heads: { [TREE]: 'abc' },
  files: { [EXCLUDE]: '' },
}

const COMPOSE = {
  model: 'claude-opus-5-5',
  promptModel: 'claude-opus-5-5',
  surfaces: [],
  tools: [],
  outputStyle: null,
  traits: [],
}

test('the asking section is sent once, last, after the sections the engine answered', () => {
  const answered = [
    { id: 'intro', text: 'You are Claude.', scope: 'shared' as const },
    { id: 'tools', text: 'Use the tools.', scope: 'session' as const },
  ]

  expect(withStanding(withStanding(answered)).map(section => section.id)).toEqual(['intro', 'tools', STANDING_ID])
  expect(withStanding(answered).at(-1)?.scope).toBe('session')
})

test('the asking section is at most 60 words and names Needs you, the dialog and what the mods ask', () => {
  expect(STANDING_TEXT.split(/\s+/).length).toBeLessThanOrEqual(60)
  expect(STANDING_TEXT).toContain('Needs you')
  expect(STANDING_TEXT).toContain('AskUserQuestion')
  expect(STANDING_TEXT).toContain('mods ask those')
})

test('the engine composes the prompt with the asking section once, last', async ($, on) => {
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude.', scope: 'shared' }] }))
  fakeHost(on, HOST)
  await startSession($)

  const ids = (await $.prompt.compose(COMPOSE)).sections.map(section => section.id)

  expect(ids.filter(id => id === STANDING_ID)).toHaveLength(1)
  expect(ids.at(-1)).toBe(STANDING_ID)
})

test('a failed ask_user sends the agent to AskUserQuestion, not to the chat', async ($, on) => {
  const host = { ...HOST, brokenClock: undefined as string | undefined }
  fakeHost(on, host)
  await startSession($)

  host.brokenClock = 'clock stopped'

  const denied = await $.tool.call({ tool: 'mcp__workflow__ask_user', question: 'Which flag?' })

  expect(denied.text).toMatch(/^ask_user could not record the question: .+; ask it with AskUserQuestion instead\.$/)
})
