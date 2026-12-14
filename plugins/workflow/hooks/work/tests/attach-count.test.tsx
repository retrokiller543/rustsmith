import { expect, test } from 'claude-code/testing'

import type { TestEngine } from './fixtures'
import { settled } from './focus-kit'
import { ask, mountInbox } from './inbox-kit'
import { openTab, runWork, tabLabels } from './session-kit'
import { ACT, OTHER, startWork } from './work-tab-kit'

/** The label of the Needs you tab as a pane mounted anew draws it, which reads the last count and recounts nothing. */
async function needsYou($: TestEngine): Promise<string | undefined> {
  const ui = await mountInbox($)
  const label = (await tabLabels(ui))[1]

  await ui.unmount()

  return label
}

test('/work attach with a name counts again what waits in the work that is then shown', async ($, on) => {
  await startWork($, on, [OTHER, ACT])
  await ask($, 'Which flag?')
  await runWork($, 'attach their-plan')
  expect(await needsYou($)).toBe('Needs you')

  await runWork($, `attach ${ACT.branch.name}`)
  expect(await needsYou($)).toBe('Needs you 1')
})

test('/work attach none counts again what waits and belongs to no work', async ($, on) => {
  await startWork($, on, [OTHER])
  await ask($, 'Which port?')
  await runWork($, 'attach their-plan')
  expect(await needsYou($)).toBe('Needs you')

  await runWork($, 'attach none')
  expect(await needsYou($)).toBe('Needs you 1')
})

test('the Attach and Show buttons count again what waits in the work they then show', async ($, on) => {
  await startWork($, on, [OTHER])
  await ask($, 'Which port?')

  const ui = await openTab($, 'work')

  await ui.press({ key: 'attach-other-plan:their-plan' })
  await settled()
  expect((await tabLabels(ui))[1]).toBe('Needs you')
  await ui.press({ key: 'toggle-other' })
  await ui.press({ key: 'attach-none-button' })
  await settled()
  expect((await tabLabels(ui))[1]).toBe('Needs you 1')
  await ui.unmount()
})

test('a count that cannot be read is drawn as unreadable after attaching, and attaching still works', async ($, on) => {
  on('state.get', { plugin: 'workflow', key: 'questions' } as object, () => ({ deny: 'no state here' }))
  await startWork($, on, [OTHER])

  expect(await runWork($, 'attach none')).toBe('No work is attached now.')
  expect(await needsYou($)).toBe('Needs you ?')
})
