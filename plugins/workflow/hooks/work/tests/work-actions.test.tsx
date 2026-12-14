import { expect, test } from 'claude-code/testing'

import { slug } from '../view/inbox'
import { ROOT } from './fixtures'
import { settled } from './focus-kit'
import { ask, openCard } from './inbox-kit'
import { SLUG } from './items-kit'
import { registeredPlan, UPPER_FOLDER } from './registered-kit'
import { labels, openTab, texts } from './session-kit'
import { ACT, attachedTo, BUILT_ACT, drawnAt, mergedPlan, startWork } from './work-tab-kit'

test('the attached item that is merged and whose worktree remains has Clean up, which only asks the lead', async ($, on) => {
  attachedTo(on, `plan:${SLUG}`)

  const trace = await startWork($, on, [mergedPlan(), { ...mergedPlan(), session: 's2', slug: 'theirs' }, { ...ACT, goal: 'open work' }])
  const ui = await openTab($, 'work', 60)

  expect(await texts(ui)).toContain('1 worktree can be cleaned up')
  expect((await labels(ui)).filter(label => label === 'Clean up')).toHaveLength(1)
  await ui.press({ key: `clean-item-plan:${SLUG}` })
  expect(trace.prompts).toEqual([`Please clean up the work item \`${SLUG}\`: call the work tool with action cleanup.`])
  await ui.unmount()
})

for (const [work, id] of [['of another session', 'plan:theirs'], ['not merged', 'act:fix/typo']] as const) {
  test(`attached work ${work} has no Clean up`, async ($, on) => {
    attachedTo(on, id)
    await startWork($, on, [mergedPlan(), { ...mergedPlan(), session: 's2', slug: 'theirs' }, { ...ACT, goal: 'open work' }])

    const ui = await openTab($, 'work', 60)

    expect(await labels(ui)).not.toContain('Clean up')
    await ui.unmount()
  })
}

test('Clean up that the lead cannot be sent is told to the person', async ($, on) => {
  attachedTo(on, `plan:${SLUG}`)

  const trace = await startWork($, on, [mergedPlan()], [], { isPromptRefused: true })
  const ui = await openTab($, 'work', 60)

  await ui.press({ key: `clean-item-plan:${SLUG}` })
  await settled()
  expect(trace.toasts.filter(toast => toast.startsWith('The lead could not be told: '))).toHaveLength(1)
  await ui.unmount()
})

test('what waits in Needs you is one line that opens it, whatever the number of items', async ($, on) => {
  const trace = await startWork($, on, [ACT, BUILT_ACT, registeredPlan(UPPER_FOLDER)])

  await ask($, 'Which flag?')
  await ask($, 'Which port?')

  const ui = await openTab($, 'work', 60)

  expect((await labels(ui)).filter(label => String(label).startsWith('Open Needs you'))).toEqual(['Open Needs you, 2 wait'])
  expect(await texts(ui)).toEqual(expect.arrayContaining(['◆ 2 ', 'need you ›']))
  trace.opens.length = 0
  await ui.press({ key: 'open-needs-you' })
  await settled()
  expect(trace.opens.map(open => open.id)).toEqual(['workflow-work'])
  expect(await openCard(ui)).toBe(slug(`q:${ROOT}:Q1`))
  await ui.unmount()
})

test('a count of what waits that cannot be read is drawn as unknown', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'no state here' }))
  await startWork($, on, [ACT])

  expect(await drawnAt($, 60)).toEqual(expect.arrayContaining(['◆ ? ']))
})

test('without a question the tab draws no line about Needs you', async ($, on) => {
  await startWork($, on, [ACT])

  expect((await drawnAt($, 60)).some(text => text.includes('need you'))).toBe(false)
})
