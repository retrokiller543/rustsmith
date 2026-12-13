import { expect, test } from 'claude-code/testing'

import { type InboxKind, questionKey } from '../inbox/collect'
import { type Section, sectionOf } from '../inbox/sections'
import { slug } from '../view/inbox'
import { NO_FORGE, ROOT, TREE } from './fixtures'
import { ask, askedTab, headings, markdown, openInbox, titles } from './inbox-kit'
import { HOST } from './questions-kit'
import { manualReview, RECORDS } from './remembered-kit'
import { labels } from './session-kit'

const CONTEXT = `Plan: ${TREE}/docs/plans/2026-12-10-collection/plan.md. All open questions are answered, and you held approval until the tab worked.`
const OPTIONS = ['Approve, start T1', 'Hold for now', 'Changes needed (say which)']

test('a title shortens the paths inside the worktree, and the context is drawn as it was written', async ($, on) => {
  const { ui } = await askedTab($, on, [[`Approve ${TREE}/docs/plans?`, { worktree: TREE, context: CONTEXT }]], { host: HOST, columns: 47 })

  expect(await titles(ui)).toEqual(['Q1 Approve docs/plans?'])
  expect(await markdown(ui)).toEqual([CONTEXT])
  await ui.unmount()
})

test('Send is there before anything is answered, and handing over to the agent comes after the questions', async ($, on) => {
  const { trace, ui } = await askedTab($, on, [['Approve the plan?', { options: OPTIONS }], ['Name the flag?']], { host: HOST, columns: 47 })

  expect(await labels(ui)).toEqual(['Q1 Approve the plan?', ...OPTIONS.map((label, at) => `${at + 1} ${label}`), 'Q2 Name the flag?', 'Send', 'Let the agent decide 2'])

  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([])

  await ui.press({ key: `choice-${slug(questionKey({ worktree: ROOT, id: 'Q1' }))}-2` })
  expect((await labels(ui)).slice(-3)).toEqual([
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
  const files = { [`${RECORDS}/review.json`]: JSON.stringify(manualReview('does the retry path need a test?')) }
  const { ui: only } = await askedTab($, on, [], { host: { commands: NO_FORGE, files } })

  expect(await headings(only)).toEqual(['DECISIONS · 1'])
  await only.unmount()

  await ask($, 'Name the flag?')
  await ask($, 'Which port?')

  const ui = await openInbox($)

  expect(await headings(ui)).toEqual(['DECISIONS · 1', 'QUESTIONS · 2'])
  await ui.unmount()
})
