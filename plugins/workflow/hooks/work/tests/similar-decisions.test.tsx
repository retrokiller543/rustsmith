import { expect, test } from 'claude-code/testing'

import { BRANCH, type Host, type TestOn } from './fixtures'
import { spawnReviewer, startSession } from './session-kit'
import { openInbox, pick, shownText, titles } from './inbox-kit'
import { DECISIONS, MANUAL, QUESTION, REMEMBERED, reviewHost, STORE_KEY } from './remembered-kit'

const OWN = {
  version: 1,
  decisions: [{ key: 'review:GENERAL-18:src/tz.rs', kind: 'review', id: 'GENERAL-18', subject: 'src/tz.rs', question: QUESTION, answer: 'ignore', at: '2026-12-10T17:00:00Z' }],
}

function host(on: TestOn, store: Host['store'] = {}, files: Record<string, string> = {}) {
  return reviewHost(on, { store, files })
}

test('a similar answer from another branch is offered, not applied', async ($, on) => {
  const trace = host(on, { [STORE_KEY]: REMEMBERED })

  await startSession($)

  const ui = await openInbox($)

  expect(await titles(ui)).toEqual([`GENERAL-18 src/tz.rs ${QUESTION}`])
  expect(await shownText(ui)).toContain('same rule on feat/7-sync: "retry path has no test — decide whether it needs one"')
  expect(trace.files.has(DECISIONS)).toBe(false)

  await pick(ui, MANUAL, 0)
  await ui.press({ key: 'send' })
  expect(trace.prompts).toEqual([`My answers from the Needs you tab:\n\n- Review finding GENERAL-18 src/tz.rs in ${BRANCH} ("${QUESTION}"): Same as before: ignore`])
  await ui.unmount()
})

test('a decision is kept in the store for every branch', async ($, on) => {
  const trace = host(on)

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, MANUAL, 1)
  await ui.press({ key: 'send' })
  expect(trace.store.get(STORE_KEY)).toMatchObject({
    version: 1,
    decisions: [{ key: 'review:GENERAL-18:src/tz.rs', branch: 'feat/42-tz', answer: 'ignore' }],
  })
  await ui.unmount()
})

test('a different rule is never matched', async ($, on) => {
  const other = { version: 1, decisions: [{ ...REMEMBERED.decisions[0], id: 'GENERAL-17', key: 'review:GENERAL-17:src/sync.rs' }] }
  const trace = host(on, { [STORE_KEY]: other })

  await startSession($)

  const ui = await openInbox($)

  await pick(ui, MANUAL, 0)
  await ui.press({ key: 'send' })
  expect(trace.prompts[0]).toContain('): fix it')
  await ui.unmount()
})

test('the reviewer is told nothing from other branches', async ($, on) => {
  const trace = host(on, { [STORE_KEY]: REMEMBERED })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  expect(trace.spawned[0]).not.toContain('Already decided')
})

test('the reviewer is told the worktree\'s own decisions and not those of other branches', async ($, on) => {
  const trace = host(on, { [STORE_KEY]: REMEMBERED }, { [DECISIONS]: JSON.stringify(OWN) })

  await startSession($)
  await (await openInbox($)).unmount()
  await spawnReviewer($)
  expect(trace.spawned[0]).toContain(`- GENERAL-18 src/tz.rs (${QUESTION}): "ignore"`)
  expect(trace.spawned[0]).not.toContain('src/sync.rs')
})

test('a remembered question that spans lines is one line in the item detail', async ($, on) => {
  const spanning = { version: 1, decisions: [{ ...REMEMBERED.decisions[0], question: 'retry path has no test —\ndecide whether it needs one' }] }

  host(on, { [STORE_KEY]: spanning })
  await startSession($)

  const ui = await openInbox($)

  expect(await shownText(ui)).toContain('rules:reviewer on feat/42-tz needs your call · same rule on feat/7-sync: "retry path has no test — decide whether it needs one"')
  await ui.unmount()
})
