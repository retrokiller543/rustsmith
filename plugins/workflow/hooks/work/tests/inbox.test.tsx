import { expect, test } from 'claude-code/testing'

import { BRANCH, fakeHost, NO_FORGE, REQUEST, ROOT, TREE } from './fixtures'
import { startSession } from './session-kit'
import { keptGate } from './gate-kit'
import { slug } from '../view/inbox'
import { ask, manualKey, openInbox, pick, shownText, titles, write } from './inbox-kit'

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

/** A host with a plan question, a watch draft, a manual review line and a gate the gate tool wrote; `files` adds to its files. */
async function host(files: Record<string, string> = {}) {
  const gate = JSON.stringify(GATE)

  return {
    commands: NO_FORGE,
    plans: { '2026-12-05-tz': PLAN },
    files: {
      [`${RECORDS}/review.json`]: JSON.stringify(REVIEW),
      [`${RECORDS}/gate.json`]: gate,
      [REQUEST]: JSON.stringify(WATCH),
      ...files,
    },
    store: await keptGate(gate),
  }
}

test('the Needs you tab gathers questions, approvals, gate decisions, manual review lines and plan questions', async ($, on) => {
  fakeHost(on, await host())
  await startSession($)
  await ask($, 'Name the flag --tz or --zone?', { worktree: TREE, options: ['--tz', '--zone'] })

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([
    '#12 reply: rename to parse_offset',
    'F1 GENERAL-4 unwrap in parse',
    'GENERAL-18 src/tz.rs decide whether the retry path needs a test',
    'Q1 Name the flag --tz or --zone?',
    'Should offsets accept Z?',
  ])
  expect((await ui.find({ type: 'Text', text: /Renamed in/ }))?.text).toBe('Renamed in the next push.')
  await ui.unmount()
})

const MANUAL = manualKey('GENERAL-18', 'src/tz.rs', 'decide whether the retry path needs a test')
const GATE_ROW = `g:${TREE}:gate:F1:GENERAL-4 unwrap in parse`
const DECISIONS = `${RECORDS}/decisions.json`

test('answers are drafted per item and sent together as one message', async ($, on) => {
  const trace = fakeHost(on, await host())

  await startSession($)
  await ask($, 'Name the flag --tz or --zone?', { options: ['--tz', '--zone'] })

  const ui = await openInbox($)

  await pick(ui, `q:${ROOT}:Q1`, 1)
  await pick(ui, MANUAL, 0)
  await write(ui, GATE_ROW, 'defer it to the follow-up PR')
  expect(trace.prompts).toEqual([])
  expect((await ui.find({ type: 'Text', text: /answered$/ }))?.text).toBe('3 of 5 answered')

  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([
    [
      'My answers from the Needs you tab:',
      '',
      '- Q1 ("Name the flag --tz or --zone?"): --zone',
      '- Gate row F1 in feat/42-tz ("GENERAL-4 unwrap in parse"): defer it to the follow-up PR',
      '- Review finding GENERAL-18 src/tz.rs in feat/42-tz ("decide whether the retry path needs a test"): fix it',
    ].join('\n'),
  ])
  expect(JSON.parse(trace.files.get(DECISIONS) ?? '{}').decisions.map((decision: { key: string; answer: string }) => [decision.key, decision.answer])).toEqual([
    ['gate:F1:GENERAL-4 unwrap in parse', 'defer it to the follow-up PR'],
    ['review:GENERAL-18:src/tz.rs', 'fix it'],
  ])
  expect(await titles(ui)).toEqual(['#12 reply: rename to parse_offset', 'Should offsets accept Z?'])
  await ui.unmount()
})

test('YOLO sends the drafted answers and hands the rest to the agent once; later questions wait again', async ($, on) => {
  const trace = fakeHost(on, await host())

  await startSession($)
  await ask($, 'Name the flag --tz or --zone?', { options: ['--tz', '--zone'] })

  const ui = await openInbox($)

  await pick(ui, `q:${ROOT}:Q1`, 0)
  await ui.press({ key: 'yolo' })
  expect(trace.prompts).toEqual([
    [
      'My answers from the Needs you tab:',
      '',
      '- Q1 ("Name the flag --tz or --zone?"): --tz',
      '',
      `Decide these yourself: pick what fits this project best, guided by how I answered similar questions before (my past answers: \`${DECISIONS}\`).`,
      '',
      '- Gate row F1 in feat/42-tz ("GENERAL-4 unwrap in parse")',
      '- Review finding GENERAL-18 src/tz.rs in feat/42-tz ("decide whether the retry path needs a test")',
      '- Open question in plan 2026-12-05-tz ("Should offsets accept `Z`? (user)")',
      '',
      "Don't ask me about any of them. In your next reply, list what you chose for each, one line each.",
      'For a plan question, mark its bullet `Answered: <your choice>`; for a gate row, record your call with the `gate` tool, action `decide`.',
    ].join('\n'),
  ])
  expect(JSON.parse(trace.files.get(DECISIONS) ?? '{}').decisions.map((decision: { answer: string }) => decision.answer)).toEqual([
    'left to the agent (yolo)',
    'left to the agent (yolo)',
  ])
  expect(await titles(ui)).toEqual(['#12 reply: rename to parse_offset'])

  await ask($, 'Ship behind a feature flag?')
  expect(await titles(ui)).toEqual(['#12 reply: rename to parse_offset', 'Q2 Ship behind a feature flag?'])
  expect(trace.notifications).toContain('main: Q2 Ship behind a feature flag?')
  await ui.unmount()
})

test('a decided review line stays off the tab after a reload', async ($, on) => {
  const decided = { version: 1, decisions: [{ key: 'review:GENERAL-18:src/tz.rs', kind: 'review', id: 'GENERAL-18', subject: 'src/tz.rs', question: 'decide whether the retry path needs a test', answer: 'ignore', at: '2026-12-10T17:00:00Z' }] }

  fakeHost(on, await host({ [DECISIONS]: JSON.stringify(decided) }))
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).not.toContain('GENERAL-18 src/tz.rs decide whether the retry path needs a test')
  await ui.unmount()
})

test('a new item raises one notification; what was there at load does not', async ($, on) => {
  const trace = fakeHost(on, await host())

  await startSession($)
  await (await openInbox($)).unmount()
  expect(trace.notifications).toEqual([])

  await ask($, 'Ship behind a feature flag?', { worktree: TREE })
  expect(trace.notifications).toEqual([`${BRANCH}: Q1 Ship behind a feature flag?`])
  expect(trace.toasts).toContain(`${BRANCH}: Q1 Ship behind a feature flag?`)
})

test('a plan question shows its bold question as the title and its background as the detail', async ($, on) => {
  const bullet = '**Load on create or on mount?** (user) The plan loads on `create`.'
  const key = `p:${TREE}:2026-12-05-tz:${bullet}`
  const text = PLAN.replace('- Should offsets accept `Z`? (user)', `- ${bullet}`)

  fakeHost(on, { commands: NO_FORGE, plans: { '2026-12-05-tz': text } })
  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual(['Load on create or on mount?'])
  expect((await ui.find({ type: 'Text', text: /open question in plan/ }))?.text).toBe('open question in plan 2026-12-05-tz, for user')
  expect(await shownText(ui)).not.toContain('The plan loads on create.')
  await ui.press({ key: `more-${slug(key)}` })
  expect(await shownText(ui)).toContain('The plan loads on create.')
  await write(ui, key, 'on create')
  expect((await ui.find({ type: 'Text', text: /answered$/ }))?.text).toBe('1 of 1 answered')
  await ui.unmount()
})
