import { expect, test } from 'claude-code/testing'

import { itemsKey } from '../items/registry'
import { beside, finishing, GONE, OTHER, sessionFile, world } from './finish-kit'
import type { Reply, TestEngine, TestOn } from './fixtures'
import { PANE, ROOT } from './fixtures'
import { settled } from './focus-kit'
import { planItem, registered, SLUG } from './items-kit'
import { labels, openTab, runWork } from './session-kit'
import { attachedTo } from './work-tab-kit'

const TAKE_OVER = `take-over-item-plan:${SLUG}`

/** A session, attached to the plan another session holds, that the engine lists as `files` say and `ps` answers for. */
async function attachedBeside($: TestEngine, on: TestOn, files: Record<string, string>, ps: Reply = GONE, extra: { isPromptRefused?: boolean } = {}) {
  attachedTo(on, `plan:${SLUG}`)

  return beside($, on, files, ps, world(), extra)
}

test('work whose session is gone has Take over, which asks the lead for the work tool and changes nothing itself', async ($, on) => {
  const trace = await attachedBeside($, on, sessionFile('s1', 10))
  const ui = await openTab($, 'work', 60)
  const before = registered(trace)

  expect(await labels(ui)).toContain('Take over')
  await ui.press({ key: TAKE_OVER })
  expect(trace.prompts).toEqual([`Please take over the work item \`${SLUG}\`, whose session is gone: call the work tool with action take-over.`])
  expect(before).toEqual([OTHER])
  expect(registered(trace)).toEqual(before)
  await ui.unmount()
})

test('work whose session still runs has no Take over', async ($, on) => {
  await attachedBeside($, on, { ...sessionFile('s1', 10), ...sessionFile('s2', 20) }, { stdout: ' 20\n' })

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
    await attachedBeside($, on, files, ps)

    const ui = await openTab($, 'work', 60)

    expect(await labels(ui)).not.toContain('Take over')
    await ui.unmount()
  })
}

test('whether a session is gone is read when the board is refreshed, and not again while the tab is drawn', async ($, on) => {
  const trace = await attachedBeside($, on, { ...sessionFile('s1', 10), ...sessionFile('s2', 20) })
  const ui = await openTab($, 'work', 60)
  const asked = () => trace.calls.filter(line => line.startsWith('ps -p')).length
  const before = asked()

  await ui.unmount()
  await (await $.ui.mount(PANE)).unmount()
  expect(before).toBeGreaterThan(0)
  expect(asked()).toBe(before)
})

test('Take over that the lead cannot be sent is told to the person', async ($, on) => {
  const trace = await attachedBeside($, on, sessionFile('s1', 10), GONE, { isPromptRefused: true })
  const ui = await openTab($, 'work', 60)

  await ui.press({ key: TAKE_OVER })
  await settled()
  expect(trace.toasts.filter(toast => toast.startsWith('The lead could not be told: '))).toHaveLength(1)
  await ui.unmount()
})

/** A plan of another session that holds one branch of its own. */
function plan(session: string, slug: string) {
  return planItem({ session, slug, draft: `${ROOT}/.tasks/drafts/${slug}/plan.md`, stacks: [{ name: 'S', base: 'main', branches: [{ name: `feat/${slug}`, tasks: ['T1'], worktree: `/${slug}`, pull: null }] }] })
}

test('a session found gone is not asked about again and stays gone, while one that runs or cannot be told about is asked again at the next refresh', async ($, on) => {
  const [gone, running, unknown] = [plan('s2', 'gone-plan'), plan('s3', 'running-plan'), plan('s4', 'unknown-plan')]
  const trace = await finishing($, on, world(), OTHER, {
    files: { ...sessionFile('s1', 10), ...sessionFile('s2', 20), ...sessionFile('s3', 30), ...sessionFile('s4', 40) },
    commands: { 'ps -p 20': GONE, 'ps -p 30': { stdout: ' 30\n' }, 'ps -p 40': { exitCode: 127 } },
    dirs: { '/gone-plan': [], '/running-plan': [], '/unknown-plan': [] },
    store: { [itemsKey(ROOT)]: { version: 1, items: [gone, running, unknown] } },
  })
  const asked = (pid: number) => trace.calls.filter(line => line.startsWith(`ps -p ${pid} `)).length

  await runWork($, 'attach none')

  const [goneAsked, runningAsked, unknownAsked] = [asked(20), asked(30), asked(40)]

  expect(Math.min(goneAsked, runningAsked, unknownAsked)).toBeGreaterThan(0)
  await runWork($, 'attach gone-plan')
  expect(asked(20)).toBe(goneAsked)
  expect(asked(30)).toBeGreaterThan(runningAsked)
  expect(asked(40)).toBeGreaterThan(unknownAsked)

  const stays = await openTab($, 'work', 60)

  expect(await labels(stays)).toContain('Take over')
  await stays.unmount()
  await runWork($, 'attach running-plan')

  const runs = await openTab($, 'work', 60)

  expect(await labels(runs)).not.toContain('Take over')
  await runs.unmount()
})
