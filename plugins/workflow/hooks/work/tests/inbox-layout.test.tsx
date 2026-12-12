import { expect, test } from 'claude-code/testing'

import { type InboxKind, questionKey } from '../inbox/collect'
import { type Section, sectionOf } from '../inbox/sections'
import { slug } from '../view/inbox'
import { COMMON_DIR_REPLY, fakeHost, NO_FORGE, PANE, ROOT, TREE, type TestEngine } from './fixtures'
import { startSession } from './session-kit'
import { ask, openInbox, shownText, titles } from './inbox-kit'
import { manualReview, RECORDS } from './remembered-kit'

const HOST = { commands: { ...NO_FORGE, ...COMMON_DIR_REPLY } }
const CONTEXT = `Plan: ${TREE}/docs/plans/2026-12-10-collection/plan.md. All open questions are answered, and you held approval until the tab worked.`
const SHORT_CONTEXT = 'Plan: docs/plans/2026-12-10-collection/plan.md. All open questions are answered, and you held approval until the tab worked.'
const OPTIONS = ['Approve, start T1', 'Hold for now', 'Changes needed (say which)']
const ID = slug(questionKey({ worktree: TREE, id: 'Q1' }))

async function narrowTab($: TestEngine) {
  await (await openInbox($)).unmount()

  return $.ui.mount({ ...PANE, requestId: 'workflow-inbox', props: { ...PANE.props, title: 'Needs you', bodyColumns: 47 } })
}

test('paths inside the worktree are shortened and a long context is folded until asked for', async ($, on) => {
  fakeHost(on, HOST)
  await startSession($)
  await ask($, `Approve ${TREE}/docs/plans?`, { worktree: TREE, context: CONTEXT })

  const ui = await narrowTab($)
  const context = async () => await ui.find({ type: 'Text', text: /^Plan: / })

  expect(await titles(ui)).toEqual(['Q1 Approve docs/plans?'])
  expect((await context())?.text).toBe(SHORT_CONTEXT)
  expect((await context())?.props.wrap).toBe('truncate-end')

  await ui.press({ key: `more-${ID}` })
  expect((await context())?.props.wrap).toBe('wrap')

  await ui.press({ key: `more-${ID}` })
  expect((await context())?.props.wrap).toBe('truncate-end')
  await ui.unmount()
})

test('Send is there before anything is answered, and handing over to the agent comes after the questions', async ($, on) => {
  const trace = fakeHost(on, HOST)

  await startSession($)
  await ask($, 'Approve the plan?', { options: OPTIONS })
  await ask($, 'Name the flag?')

  const ui = await narrowTab($)
  const labels = (await ui.findAll({ type: 'Button' })).map(button => button.props.label)

  expect(labels).toEqual([...OPTIONS, 'Send answers', 'Let the agent decide all 2'])

  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([])

  await ui.press({ key: `short-${slug(questionKey({ worktree: ROOT, id: 'Q1' }))}-2` })
  expect((await ui.findAll({ type: 'Button' })).map(button => button.props.label).slice(-3)).toEqual([
    'Send 1 answer',
    'Discard',
    'Let the agent decide the other 1',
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

  expect(await shownText(only)).toContain('Decisions (1)')
  expect(await shownText(only)).not.toContain('Questions')
  await only.unmount()

  await ask($, 'Name the flag?')
  await ask($, 'Which port?')

  const ui = await openInbox($)
  const lines = (await shownText(ui)).split('\n')

  expect(lines.filter(line => /^(Decisions|Questions|Notifications) \(/.test(line))).toEqual(['Decisions (1)', 'Questions (2)'])
  await ui.unmount()
})
