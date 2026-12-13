import { expect, test } from 'claude-code/testing'

import { type InboxKind, questionKey } from '../inbox/collect'
import { type Section, sectionOf } from '../inbox/sections'
import { slug } from '../view/inbox'
import { COMMON_DIR_REPLY, fakeHost, NO_FORGE, PANE, ROOT, TREE, type TestEngine } from './fixtures'
import { startSession } from './session-kit'
import { ask, headings, openInbox, titles } from './inbox-kit'
import { manualReview, RECORDS } from './remembered-kit'

const HOST = { commands: { ...NO_FORGE, ...COMMON_DIR_REPLY } }
const CONTEXT = `Plan: ${TREE}/docs/plans/2026-12-10-collection/plan.md. All open questions are answered, and you held approval until the tab worked.`
const OPTIONS = ['Approve, start T1', 'Hold for now', 'Changes needed (say which)']

async function narrowTab($: TestEngine) {
  await (await openInbox($)).unmount()

  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you', bodyColumns: 47 } })
}

test('a title shortens the paths inside the worktree, and the context is drawn as it was written', async ($, on) => {
  fakeHost(on, HOST)
  await startSession($)
  await ask($, `Approve ${TREE}/docs/plans?`, { worktree: TREE, context: CONTEXT })

  const ui = await narrowTab($)

  expect(await titles(ui)).toEqual(['Q1 Approve docs/plans?'])
  expect((await ui.findAll({ type: 'Markdown' })).map(drawn => drawn.props.text)).toEqual([CONTEXT])
  await ui.unmount()
})

test('Send is there before anything is answered, and handing over to the agent comes after the questions', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await ask($, 'Approve the plan?', { options: OPTIONS })
  await ask($, 'Name the flag?')

  const ui = await narrowTab($)
  const labels = (await ui.findAll({ type: 'Button' })).map(button => button.props.label)

  expect(labels).toEqual(['Q1 Approve the plan?', ...OPTIONS.map((label, at) => `${at + 1} ${label}`), 'Q2 Name the flag?', 'Send', 'Let the agent decide 2'])

  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([])

  await ui.press({ key: `choice-${slug(questionKey({ worktree: ROOT, id: 'Q1' }))}-2` })
  expect((await ui.findAll({ type: 'Button' })).map(button => button.props.label).slice(-3)).toEqual([
    'Send 1',
    'Discard',
    'Let the agent decide 1',
  ])
  await ui.unmount()
})

test('each kind of item belongs to one section', () => {
  const kinds: Record<InboxKind, Section> = {
    question: 'questions',
    plan: 'questions',
    manual: 'decisions',
    decision: 'decisions',
    approval: 'decisions',
    ready: 'decisions',
    consent: 'decisions',
    blocked: 'notifications',
    handoff: 'notifications',
    done: 'notifications',
  }

  for (const [kind, section] of Object.entries(kinds)) expect(sectionOf(kind as InboxKind)).toBe(section)
})

test('the tab names each section that has items, with its count, and no other', async ($, on) => {
  fakeHost(on, { commands: NO_FORGE, files: { [`${RECORDS}/review.json`]: JSON.stringify(manualReview('does the retry path need a test?')) } })
  await startSession($)

  const only = await openInbox($)

  expect(await headings(only)).toEqual(['DECISIONS · 1'])
  await only.unmount()

  await ask($, 'Name the flag?')
  await ask($, 'Which port?')

  const ui = await openInbox($)

  expect(await headings(ui)).toEqual(['DECISIONS · 1', 'QUESTIONS · 2'])
  await ui.unmount()
})
