import { expect, test } from 'claude-code/testing'

import { bothBranches, finishing, sessionFile, world } from './finish-kit'
import type { Reply, TestEngine, TestOn } from './fixtures'
import { PANE } from './fixtures'
import { settled } from './focus-kit'
import { SLUG } from './items-kit'
import { labels, openTab } from './session-kit'
import { attachedTo } from './work-tab-kit'

const OTHER = bothBranches({ session: 's2' })
const GONE: Reply = { exitCode: 1, stderr: '' }
const TAKE_OVER = `take-over-item-plan:${SLUG}`

/** A session, attached to the plan another session holds, that the engine lists as `files` say and `ps` answers for. */
async function beside($: TestEngine, on: TestOn, files: Record<string, string>, ps: Reply = GONE, extra: { isPromptRefused?: boolean } = {}) {
  attachedTo(on, `plan:${SLUG}`)

  return finishing($, on, world(), OTHER, { files, commands: { 'ps -p': ps }, ...extra })
}

test('work whose session is gone has Take over, which asks the lead for the work tool and changes nothing itself', async ($, on) => {
  const trace = await beside($, on, sessionFile('s1', 10))
  const ui = await openTab($, 'work', 60)

  expect(await labels(ui)).toContain('Take over')
  await ui.press({ key: TAKE_OVER })
  expect(trace.prompts).toEqual([`Please take over the work item \`${SLUG}\`, whose session is gone: call the work tool with action take-over.`])
  expect(trace.store.size).toBeGreaterThan(0)
  await ui.unmount()
})

test('work whose session still runs has no Take over', async ($, on) => {
  await beside($, on, { ...sessionFile('s1', 10), ...sessionFile('s2', 20) }, { stdout: ' 20\n' })

  const ui = await openTab($, 'work', 60)

  expect(await labels(ui)).not.toContain('Take over')
  await ui.unmount()
})

for (const [why, files, ps] of [
  ['there is no list of sessions', {}, GONE],
  ['the list lacks this session', sessionFile('s3', 30), GONE],
  ['ps cannot say', { ...sessionFile('s1', 10), ...sessionFile('s2', 20) }, { exitCode: 127 }],
] as [string, Record<string, string>, Reply][]) {
  test(`work of a session that cannot be told gone has no Take over: ${why}`, async ($, on) => {
    await beside($, on, files, ps)

    const ui = await openTab($, 'work', 60)

    expect(await labels(ui)).not.toContain('Take over')
    await ui.unmount()
  })
}

test('whether a session is gone is read when the board is refreshed, and not again while the tab is drawn', async ($, on) => {
  const trace = await beside($, on, { ...sessionFile('s1', 10), ...sessionFile('s2', 20) })
  const ui = await openTab($, 'work', 60)
  const asked = () => trace.calls.filter(line => line.startsWith('ps -p')).length
  const before = asked()

  await ui.unmount()
  await (await $.ui.mount(PANE)).unmount()
  expect(before).toBeGreaterThan(0)
  expect(asked()).toBe(before)
})

test('Take over that the lead cannot be sent is told to the person', async ($, on) => {
  const trace = await beside($, on, sessionFile('s1', 10), GONE, { isPromptRefused: true })
  const ui = await openTab($, 'work', 60)

  await ui.press({ key: TAKE_OVER })
  await settled()
  expect(trace.toasts.filter(toast => toast.startsWith('The lead could not be told: '))).toHaveLength(1)
  await ui.unmount()
})
