import { expect, test } from 'claude-code/testing'

import { fakeHost, NO_FORGE } from './fixtures'
import { seededGate, WAITING } from './gate-kit'
import { openInbox } from './inbox-kit'
import { manualReview, RECORDS, reviewHost } from './remembered-kit'
import { startSession } from './session-kit'
import { TREE, type TestEngine, type TestOn } from './fixtures'

const SOURCE = Array.from({ length: 12 }, (_, index) => `let line_${index + 1} = ${index + 1};`).join('\n')
const HUNK = '@@ -5 +5 @@\n-let line_5 = 5;\n+let line_5 = 50;'

/** The tab on one manual review line about src/tz.rs:5, as `finding` extends it, over the files of `files`. */
async function cardWith($: TestEngine, on: TestOn, finding: Record<string, unknown>, files: Record<string, string> = { [`${TREE}/src/tz.rs`]: SOURCE }, links: Record<string, string> = {}, heads: Record<string, string> = {}) {
  const base = manualReview('decide it', 5)

  reviewHost(on, { links, heads, files: { ...files, [`${RECORDS}/review.json`]: JSON.stringify({ ...base, results: [{ ...base.results[0], ...finding }] }) } })
  await startSession($)

  return openInbox($)
}

async function codes(ui: Awaited<ReturnType<typeof openInbox>>) {
  return (await ui.findAll({ type: 'Code' })).map(({ props }) => props)
}

test('the open card of a review line with a fix shows the fix as a diff and reads nothing from the file', async ($, on) => {
  const ui = await cardWith($, on, { fix: HUNK }, {})

  expect(await codes(ui)).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
})

test('the open card of a review line without a fix shows the lines around its place, numbered from the first', async ($, on) => {
  const ui = await cardWith($, on, {})

  expect(await codes(ui)).toEqual([{ source: SOURCE.split('\n').slice(1, 8).join('\n'), path: 'src/tz.rs', startLine: 2 }])
})

test('the open card says why there is no code when the file leads out of the worktree', async ($, on) => {
  const secret = '/home/me/.ssh/key'
  const ui = await cardWith($, on, { file: 'src/key' }, { [secret]: 'private' }, { [`${TREE}/src/key`]: secret })

  expect(await codes(ui)).toEqual([])
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('No code shown: src/key is a link that leads out of the worktree')
})

test('the code of a finding of a stale review says that the lines may have moved', async ($, on) => {
  const ui = await cardWith($, on, {}, undefined, {}, { [TREE]: 'moved-on' })

  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain(`src/tz.rs:5 (the review is stale: the lines may have moved)`)
})

test('the code of a finding of a review that is not stale carries no such note', async ($, on) => {
  const ui = await cardWith($, on, {}, undefined, {}, { [TREE]: 'abc' })

  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).toContain('src/tz.rs:5')
  expect(JSON.stringify(await ui.findAll({ type: 'Text' }))).not.toContain('may have moved')
})

test('the open card of a gate row shows the fix the review gave for the same rule and file', async ($, on) => {
  const { files, store } = await seededGate([{ ...WAITING, rule: 'GENERAL-4', file: 'src/tz.rs', line: 5 }], 'ledger')
  const base = manualReview('x', 5)
  const review = { ...base, results: [{ ...base.results[0], id: 'GENERAL-4', status: 'fail', fix: HUNK }] }

  fakeHost(on, { commands: NO_FORGE, files: { ...files, [`${RECORDS}/review.json`]: JSON.stringify(review), [`${TREE}/src/tz.rs`]: SOURCE }, store })
  await startSession($)

  expect(await codes(await openInbox($))).toEqual([{ source: HUNK, path: 'src/tz.rs', format: 'diff' }])
})
