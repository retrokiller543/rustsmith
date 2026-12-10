import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, PANE, REQUEST, startSession, TREE, type TestEngine } from './fixtures'

const PLAN = [
  '# Timezone offsets',
  '',
  `**Branch:** ${BRANCH}`,
  '',
  '## Open questions',
  '',
  '- Should offsets accept `Z`? (user)',
  '- ~~Keep the old flag?~~ Answered: no',
  '- Which crate for parsing? Answered: chrono',
  '',
  '## Tasks',
  '',
  '- [ ] **T1 — parse offsets**',
].join('\n')
const RECORDS = `${TREE}/.tasks/feat+42-tz`
const REVIEW = {
  version: 1,
  head: 'abc',
  fingerprint: 'f',
  at: '2026-12-10T16:40:00Z',
  scope: 'working tree',
  verdict: 'failing',
  results: [{ id: 'GENERAL-18', by: 'rules:reviewer', status: 'manual', file: 'src/tz.rs', text: 'decide whether the retry path needs a test' }],
}
const GATE = {
  version: 1,
  kind: 'code',
  head: 'abc',
  fingerprint: 'f',
  at: '2026-12-10T16:55:00Z',
  state: 'ledger',
  rows: [{ id: 'F1', finding: 'GENERAL-4 unwrap in parse', disposition: 'needs-decision', verification: null }],
}
const WATCH = {
  pulls: [{ number: 12, branch: BRANCH, worktree: TREE }],
  handledThrough: 0,
  pending: [{ number: 12, id: 'inline:9', kind: 'reply', summary: 'rename to parse_offset', draft: 'Renamed in the next push.' }],
}

function host() {
  return {
    commands: { 'gh auth status': { exitCode: 1 }, 'tea logins list': { stdout: '[]' } },
    plans: { '2026-12-05-tz': PLAN },
    files: {
      [`${RECORDS}/review.json`]: JSON.stringify(REVIEW),
      [`${RECORDS}/gate.json`]: JSON.stringify(GATE),
      [REQUEST]: JSON.stringify(WATCH),
    },
  }
}

async function ask($: TestEngine, question: string, extra: Record<string, unknown> = {}) {
  await $.tool.call({ tool: 'mcp__workflow__ask_user', question, ...extra })
}

async function openInbox($: TestEngine) {
  await $.command.run({
    command: 'work',
    args: 'inbox',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you' } })
}

async function titles(ui: Awaited<ReturnType<typeof openInbox>>): Promise<string[]> {
  const texts = await ui.findAll({ type: 'Text' })

  return texts.filter(text => text.props.bold === true).map(text => text.text.trim())
}

test('the Needs you tab gathers questions, approvals, gate decisions, manual review lines and plan questions', async ($, on) => {
  fakeHost(on, host())
  await startSession($)
  await ask($, 'Name the flag --tz or --zone?', { worktree: TREE, options: ['--tz', '--zone'] })

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([
    'Q1 Name the flag --tz or --zone?',
    '#12 reply: rename to parse_offset',
    'F1 GENERAL-4 unwrap in parse',
    'GENERAL-18 src/tz.rs decide whether the retry path needs a test',
    'Should offsets accept `Z`? (user)',
  ])
  expect((await ui.find({ type: 'Text', text: /Renamed in/ }))?.text).toBe('  Renamed in the next push.')
  await ui.unmount()
})

test('an answer typed in the tab goes to the session as the person\'s message and closes the question', async ($, on) => {
  const trace = fakeHost(on, host())

  await startSession($)
  await ask($, 'Name the flag --tz or --zone?', { options: ['--tz', '--zone'] })

  const ui = await openInbox($)

  await ui.press({ key: 'option-q-Q1-1' })
  expect(trace.prompts).toEqual(['Answer to Q1 ("Name the flag --tz or --zone?"): --zone'])
  expect(await ui.find({ type: 'Text', text: /^ {2}Q1/ })).toBeUndefined()

  await ui.input({ key: 'answer-m-work-app-claude-worktrees-feat-42-tz-GENERAL-18-src-tz-rs-null', text: 'yes, add one' })
  expect(trace.prompts[1]).toBe('On review finding GENERAL-18 src/tz.rs in feat/42-tz: yes, add one')
  await ui.unmount()
})

test('a new item raises one notification; what was there at load does not', async ($, on) => {
  const trace = fakeHost(on, host())

  await startSession($)
  await (await openInbox($)).unmount()
  expect(trace.notifications).toEqual([])

  await ask($, 'Ship behind a feature flag?', { worktree: TREE })
  expect(trace.notifications).toEqual([`${BRANCH}: Q1 Ship behind a feature flag?`])
  expect(trace.toasts).toContain(`${BRANCH}: Q1 Ship behind a feature flag?`)
})
