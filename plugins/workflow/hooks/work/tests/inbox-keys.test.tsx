import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, startSession, TREE } from './fixtures'
import { ask, openInbox, titles } from './inbox-kit'

const COMMANDS = { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } }
// Long enough that the part of an item's key naming the plan fills an element key by itself.
const LONG_SLUG = '2026-12-10-a-plan-slug-long-enough-to-push-the-question-past-the-cut'
const PLAN = ['# P', '', `**Branch:** ${BRANCH}`, '', '## Open questions', '', '- Select all?', '- Keep rows?', '', '## Tasks'].join('\n')
const FINDING = { id: 'GENERAL-2', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs' }
const REVIEW = {
  version: 1,
  head: 'abc',
  fingerprint: 'f',
  at: '2026-12-10T16:40:00Z',
  scope: 'working tree',
  verdict: 'failing',
  results: [
    { ...FINDING, line: 8, text: 'is this error safe to drop?' },
    { ...FINDING, line: 90, text: 'and this one?' },
  ],
}

// The engine refuses a whole tree that repeats a key, which leaves the tab on its last drawing.
test('plan questions whose keys only differ past the cut are all drawn, beside new questions', async ($, on) => {
  fakeHost(on, { commands: COMMANDS, plans: { [LONG_SLUG]: PLAN } })
  await startSession($)

  const ui = await openInbox($)

  await ask($, 'Which flag?')
  expect(await titles(ui)).toEqual(['Q1 Which flag?', 'Select all?', 'Keep rows?'])
  await ui.unmount()
})

test('two manual findings of one rule in one file are both drawn', async ($, on) => {
  fakeHost(on, { commands: COMMANDS, files: { [`${TREE}/.tasks/feat+42-tz/review.json`]: JSON.stringify(REVIEW) } })
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([
    'GENERAL-2 src/tz.rs:8 is this error safe to drop?',
    'GENERAL-2 src/tz.rs:90 and this one?',
  ])
  await ui.unmount()
})
